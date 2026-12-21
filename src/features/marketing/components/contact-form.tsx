"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Loader2, MailCheck } from "lucide-react";
import { Input, Textarea } from "@/shared/ui/input";
import { TurnstileWidget } from "@/shared/ui/turnstile-widget";
import { CAPTCHA_MISSING_MESSAGE, useTurnstile } from "@/shared/ui/use-turnstile";
import { FormError } from "@/shared/ui/form-error";
import {
  CONTACT_LIMITS,
  CONTACT_TOPICS,
  CONTACT_TOPIC_LABELS,
  contactSchema,
  type ContactTopic,
} from "@/shared/lib/contact";
import { LEGAL } from "@/shared/lib/legal";
import { UserError, failureText, readJson, readProblem } from "@/shared/lib/read-problem";

const NO_CONNECTION = `No connection to the server. Please write to me directly at ${LEGAL.email}.`;
const FAILED = `That didn't work. Please write to me directly at ${LEGAL.email}.`;

/**
 * The contact form on /contact, the second way next to the email address.
 *
 * Sends to POST /api/contact (human check and rate limit live there). Whoever can't or won't use the form finds the address right
 * above it on the page; every error message names it explicitly.
 */
export function ContactForm() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [topic, setTopic] = useState<ContactTopic>("question");
  const [message, setMessage] = useState("");
  const [trap, setTrap] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const captcha = useTurnstile();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const parsed = contactSchema.safeParse({ name, email, topic, message, website: trap });
    if (!parsed.success) {
      const fields = new Set(parsed.error.issues.map((i) => String(i.path[0])));
      setError(
        fields.has("email")
          ? "Please enter a valid email address so I can reply."
          : `Your message needs at least ${CONTACT_LIMITS.messageMin} and at most ${CONTACT_LIMITS.messageMax} characters.`
      );
      return;
    }
    if (captcha.missing) {
      setError(CAPTCHA_MISSING_MESSAGE);
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...parsed.data, turnstileToken: captcha.token ?? undefined }),
      });
      if (!res.ok) throw await readProblem(res, FAILED);
      // Only what the route confirms as JSON with `ok: true` counts as sent. A 2xx status alone is not enough: a Wi-Fi's sign-in page or a
      // proxy also answers with 200, but with an HTML page.
      if ((await readJson<{ ok?: unknown }>(res))?.ok !== true) throw new UserError(FAILED);
      setSent(true);
    } catch (err) {
      setError(failureText(err, { network: NO_CONNECTION, fallback: FAILED }));
      // A token can be redeemed once, and the server may have redeemed it even without a usable response.
      captcha.refresh();
    } finally {
      setLoading(false);
    }
  }

  if (sent) {
    return (
      <div className="card-surface max-w-2xl space-y-3 p-6" role="status">
        <div className="flex h-11 w-11 items-center justify-center rounded-full border border-success/30 bg-success/10">
          <MailCheck className="h-5 w-5 text-success" strokeWidth={1.8} aria-hidden />
        </div>
        <h2 className="text-[20px] font-semibold tracking-[-0.01em] text-foreground">
          Received, thank you.
        </h2>
        <p className="text-[15px] leading-[1.6] text-secondary">
          I&apos;ll get back to you at <span className="text-foreground">{email}</span>, usually
          within a few days, sooner for a real bug.
        </p>
        <button
          type="button"
          onClick={() => {
            setMessage("");
            setSent(false);
            captcha.refresh();
          }}
          className="text-[14px] text-accent-text underline underline-offset-2"
        >
          Write another message
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="card-surface max-w-2xl space-y-4 p-6" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="contact-name" className="block text-[13px] font-medium text-foreground">
            Name <span className="font-normal text-tertiary">(optional)</span>
          </label>
          <Input
            id="contact-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="name"
            maxLength={CONTACT_LIMITS.name}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="contact-email" className="block text-[13px] font-medium text-foreground">
            Email
          </label>
          <Input
            id="contact-email"
            type="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            maxLength={CONTACT_LIMITS.email}
            required
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="contact-topic" className="block text-[13px] font-medium text-foreground">
          What is it about?
        </label>
        <select
          id="contact-topic"
          value={topic}
          onChange={(e) => setTopic(e.target.value as ContactTopic)}
          className="h-11 w-full rounded-lg border border-border bg-surface px-3.5 text-sm text-foreground transition-colors duration-200 focus:border-ring focus:outline-hidden input-glow"
        >
          {CONTACT_TOPICS.map((t) => (
            <option key={t} value={t}>
              {CONTACT_TOPIC_LABELS[t]}
            </option>
          ))}
        </select>
      </div>

      {topic === "report" && (
        <div
          role="note"
          className="rounded-xl border border-accent/30 bg-accent-subtle px-4 py-3 text-[13px] leading-relaxed text-secondary"
        >
          <p className="font-medium text-foreground">What a report should include</p>
          <ul className="mt-1.5 list-disc space-y-1 pl-5">
            <li>where you found the content (web address or exact location),</li>
            <li>why you think it is illegal,</li>
            <li>your name, if you want to give it (I do need the email address).</li>
          </ul>
          <p className="mt-1.5">
            By sending this, you confirm in good faith that the information you give is accurate and
            complete. I&apos;ll confirm by email that your report has arrived and let you know my
            decision. More on this in the{" "}
            <Link href="/acceptable-use" className="text-accent-text underline underline-offset-2">
              acceptable use policy
            </Link>
            .
          </p>
        </div>
      )}

      <div className="space-y-1.5">
        <label htmlFor="contact-message" className="block text-[13px] font-medium text-foreground">
          Your message
        </label>
        <Textarea
          id="contact-message"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          maxLength={CONTACT_LIMITS.messageMax}
          rows={6}
          required
        />
        <p className="text-[12px] text-tertiary">
          Please never send me your password or an API key.
        </p>
      </div>

      {/* Bait for bots: humans don't see or fill this field. */}
      <div aria-hidden="true" className="absolute left-[-9999px] h-0 w-0 overflow-hidden">
        <input
          type="text"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          value={trap}
          onChange={(e) => setTrap(e.target.value)}
        />
      </div>

      <TurnstileWidget {...captcha.widgetProps} />

      <FormError>{error}</FormError>

      <button
        type="submit"
        disabled={loading}
        className="group flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60 sm:w-auto sm:px-6"
      >
        {loading ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-label="Sending" />
        ) : (
          <>
            Send message
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
          </>
        )}
      </button>

      <p className="text-[12px] leading-normal text-tertiary">
        I only use your details to reply to you. More in the{" "}
        <Link href="/privacy" className="text-accent-text underline underline-offset-2">
          privacy policy
        </Link>
        .
      </p>
    </form>
  );
}
