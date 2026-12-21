import { NextResponse } from "next/server";
import { z, responseIssues } from "@/shared/lib/zod";
import { problem, rateLimitedProblem } from "@/server/http/api-problem";
import { readBody } from "@/server/http/validated-body";
import { messagesFor } from "@/server/i18n";
import { rateLimit, rateLimitKey, clientIp } from "@/server/security/rate-limit";
import { verifyTurnstileToken, MAX_TURNSTILE_TOKEN_CHARS } from "@/server/security/turnstile";
import { mailConfigured, sendMail } from "@/server/mail/resend";
import { CONTACT_TOPIC_LABELS, contactSchema } from "@/shared/lib/contact";
import { LEGAL } from "@/shared/lib/legal";
import { logWarning } from "@/shared/lib/observability";

export const runtime = "nodejs";

/**
 * The contact form on /contact: one message, by mail to the operator. Anonymous, so built like /api/auth: first the rate limit
 * (cheap, before reading the body), then body and schema, then the human check, then the send. Nothing is stored, the message
 * afterwards lies only in the operator's mailbox (and for 30 days in Resend's send log).
 * Two limits, because the send is coupled to the auth mails' Resend access (see server/mail/resend.ts): five messages per hour
 * and address, and twenty per day in total. Without the second a swarm could use up Resend's daily limit and thereby crowd out
 * real users' reset links.
 */
const PER_IP = { limit: 5, windowMs: 60 * 60 * 1000 };
const PER_DAY = { limit: 20, windowMs: 24 * 60 * 60 * 1000 };

const requestSchema = contactSchema.extend({
  turnstileToken: z.string().max(MAX_TURNSTILE_TOKEN_CHARS).optional(),
});

export async function POST(req: Request) {
  const rl = await rateLimit(rateLimitKey(req, "contact"), PER_IP);
  if (!rl.allowed) {
    return rateLimitedProblem("You've just sent several messages. Please wait a while and try again later.", rl);
  }

  // The contact form is English, so are its errors.
  const read = await readBody(req, { tooLarge: "Your message is too large.", unreadable: messagesFor("en").api.unreadable });
  if (read instanceof Response) return read;

  const parsed = requestSchema.safeParse(read.body);
  if (!parsed.success) {
    return problem(400, "Please check your details: a valid email address and a message of at least 10 characters.", {
      issues: responseIssues(parsed.error.issues),
    });
  }
  const input = parsed.data;

  // Decoy field filled: a bot. Answer like a success, send nothing.
  if (input.website) return NextResponse.json({ ok: true });

  const verdict = await verifyTurnstileToken(input.turnstileToken, clientIp(req));
  if (!verdict.ok) {
    logWarning("turnstile.rejected", { action: "contact", reason: verdict.reason });
    return problem(
      403,
      "The human check failed. Please reload the page and try again.",
      { kind: "captcha" }
    );
  }

  if (!mailConfigured()) {
    return problem(503, `The form isn't available right now. Please write to me directly at ${LEGAL.email}.`);
  }

  const day = await rateLimit("contact:all", PER_DAY);
  if (!day.allowed) {
    return problem(503, `A lot of messages have already come in today. Please write to me directly at ${LEGAL.email}.`);
  }

  const topic = CONTACT_TOPIC_LABELS[input.topic];
  const sender = input.name ? `${input.name} <${input.email}>` : input.email;
  const sent = await sendMail({
    to: LEGAL.email,
    replyTo: input.email,
    subject: `Contact: ${topic}`,
    text: `New message from the contact form\n\nTopic: ${topic}\nFrom: ${sender}\n\n${input.message}\n`,
  });
  if (!sent.ok) {
    return problem(502, `Your message couldn't be sent. Please write to me directly at ${LEGAL.email}.`);
  }

  // A report of illegal content (Digital Services Act, Art. 16(4)) is confirmed to the sender. Only then: a confirmation to an
  // address someone types into the form would otherwise be a way to deliver mails to a third party. The text doesn't repeat the
  // message. If the confirmation fails, the report has arrived anyway: no error for the sender, only a log entry.
  if (input.topic === "report") {
    const ack = await sendMail({
      to: input.email,
      subject: "Your report has been received",
      text:
        "Hello,\n\nYour report sent through the form on promptprinter.app has reached me. " +
        "I'll look into it and let you know my decision.\n\n" +
        "If you didn't send this report yourself, you can ignore this email.\n\n" +
        `${LEGAL.operator}\nPromptPrinter\n`,
    });
    if (!ack.ok) logWarning("contact.ack_failed", { reason: ack.reason });
  }

  return NextResponse.json({ ok: true });
}
