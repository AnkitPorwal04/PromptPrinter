"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import * as z from "@/shared/lib/zod";
import { ArrowRight, Loader2, MailCheck } from "lucide-react";
import { postAuthAction } from "@/shared/lib/auth-client";
import { AuthExperienceShell } from "@/features/auth/components/auth-experience-shell";
import { TurnstileWidget } from "@/shared/ui/turnstile-widget";
import { CAPTCHA_MISSING_MESSAGE, useTurnstile } from "@/shared/ui/use-turnstile";
import { FormError } from "@/shared/ui/form-error";
import { Input } from "@/shared/ui/input";
import { adoptPrefilledValue } from "@/features/auth/lib/prefilled-input";

const emailSchema = z.string().email("Please enter a valid email address");

/**
 * "Forgot your password?", right column of the auth shell. The reset link goes through /auth/callback, which redirects to the "Set a
 * new password" page. With a site key the Turnstile token goes along.
 */
export function RequestPasswordResetExperience() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);

  // Once after hydration: the page arrives statically with the form, an address already entered goes into state
  // (lib/prefilled-input.ts).
  useEffect(() => {
    adoptPrefilledValue(emailRef.current, setEmail);
  }, []);

  const captcha = useTurnstile();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const parsed = emailSchema.safeParse(email);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid email");
      return;
    }
    if (captcha.missing) {
      setError(CAPTCHA_MISSING_MESSAGE);
      return;
    }

    setLoading(true);
    try {
      const result = await postAuthAction({ action: "reset-password", email }, captcha.token);
      // The route always answers the same, also during the mail cooldown and for an unknown address. Only the per-address limit and a
      // failed human check end up here; neither says anything about the account.
      if (!result.ok) {
        setError(result.message);
        captcha.refresh();
        return;
      }
      setSent(true);
    } finally {
      setLoading(false);
    }
  }

  if (sent) {
    return (
      <AuthExperienceShell
        panelTitle="We'll sort this out."
        panelSub="A new link, a new password, and you're back in."
      >
        <div className="space-y-6 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-success/30 bg-success/10">
            <MailCheck className="h-7 w-7 text-success" strokeWidth={1.8} />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-[2rem] font-bold leading-[1.1] tracking-tight text-foreground">
              Email on its way
            </h1>
            <p className="text-[15px] font-light text-secondary">
              If an account with <span className="text-foreground">{email}</span> exists, we&apos;ve
              sent a reset link. Check your spam folder too. If nothing arrives, wait a minute and
              request the link again.
            </p>
          </div>
          <p className="text-[13px] text-secondary">
            <Link href="/login" className="text-accent-text underline underline-offset-2">
              Back to sign in
            </Link>
          </p>
        </div>
      </AuthExperienceShell>
    );
  }

  return (
    <AuthExperienceShell
      panelTitle="We'll sort this out."
      panelSub="A new link, a new password, and you're back in."
    >
      <div className="space-y-1.5">
        <h1 className="text-[2rem] font-bold leading-[1.1] tracking-tight text-foreground">
          Forgot your password?
        </h1>
        <p className="text-[15px] font-light text-secondary">
          Enter your email and we&apos;ll send you a reset link.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="reset-email" className="block text-[13px] font-medium text-foreground">
            Email
          </label>
          <Input
            ref={emailRef}
            id="reset-email"
            type="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
          />
        </div>

        <TurnstileWidget {...captcha.widgetProps} />

        <FormError>{error}</FormError>

        <button
          type="submit"
          disabled={loading}
          className="group flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60"
        >
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <>
              Send link
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </>
          )}
        </button>
      </form>

      <p className="text-center text-[13px] text-secondary">
        Remembered it?{" "}
        <Link href="/login" className="text-accent-text underline underline-offset-2">
          Sign in
        </Link>
      </p>
    </AuthExperienceShell>
  );
}
