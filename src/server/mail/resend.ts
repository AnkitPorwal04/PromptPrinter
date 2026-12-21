import "server-only";

import { captureError, logWarning } from "@/shared/lib/observability";

/**
 * Sending single mails over Resend's HTTP interface.
 *
 * The auth mails (password reset, confirmation) do NOT go through here but through the SMTP access Supabase itself serves.
 * This is the app's own sending, so far only for the contact form.
 *
 * ⚠️ Both share one account and so Resend's daily limit (free: 100 mails a day, 3000 a month). Whoever can generate mails
 * through this path can displace other users' reset links. So every route that sends from here has its own daily limit (see
 * /api/contact).
 *
 * Without `RESEND_API_KEY` the module sends nothing and says so: no silent success, so a form never reports "sent" when
 * nothing arrived.
 */

const RESEND_URL = "https://api.resend.com/emails";

/** Upper bound for how long a hanging connection may keep the request open. */
const TIMEOUT_MS = 10_000;

/** The domain is verified in Resend (promptprinter.app). */
export const MAIL_FROM = "PromptPrinter <noreply@promptprinter.app>";

export type MailResult =
  | { ok: true }
  | { ok: false; reason: "not-configured" | "rejected" | "unreachable" };

export function mailConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.RESEND_API_KEY?.trim());
}

export async function sendMail(mail: {
  to: string;
  replyTo?: string;
  subject: string;
  text: string;
}): Promise<MailResult> {
  const key = process.env.RESEND_API_KEY?.trim();
  if (!key) return { ok: false, reason: "not-configured" };

  try {
    const res = await fetch(RESEND_URL, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: MAIL_FROM,
        to: [mail.to],
        reply_to: mail.replyTo,
        // A line break in the subject would be a way to inject headers.
        subject: mail.subject.replace(/[\r\n]+/g, " ").slice(0, 200),
        text: mail.text,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) {
      // Only the status goes to the log: the response text can contain addresses from the mail.
      logWarning("mail.rejected", { status: res.status });
      return { ok: false, reason: "rejected" };
    }
    return { ok: true };
  } catch (err) {
    captureError("mail.unreachable", err);
    return { ok: false, reason: "unreachable" };
  }
}
