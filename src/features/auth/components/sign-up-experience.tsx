"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as z from "@/shared/lib/zod";
import { ArrowRight, Loader2, MailCheck } from "lucide-react";
import { postAuthAction } from "@/shared/lib/auth-client";
import { AuthExperienceShell } from "@/features/auth/components/auth-experience-shell";
import { OAuthButtons } from "@/features/auth/components/oauth-buttons";
import { TurnstileWidget } from "@/shared/ui/turnstile-widget";
import { CAPTCHA_MISSING_MESSAGE, useTurnstile } from "@/shared/ui/use-turnstile";
import { FormError } from "@/shared/ui/form-error";
import { Input } from "@/shared/ui/input";
import { PasswordInput } from "@/shared/ui/password-input";
import { SuccessCelebration } from "@/shared/brand/success-celebration";
import { nextPathFromLocation } from "@/features/auth/lib/location-search";
import { adoptPrefilledCheck, adoptPrefilledValue } from "@/features/auth/lib/prefilled-input";
import {
  MIN_PASSWORD_LENGTH,
  PASSWORD_RULE_HINT,
  weakPasswordMessage,
  weakPasswordReason,
} from "@/shared/lib/password";

const schema = z.object({
  email: z.string().email("Please enter a valid email address"),
  password: z.string().min(MIN_PASSWORD_LENGTH, PASSWORD_RULE_HINT),
});

/**
 * Signup, right column of the two-column auth layout (Finn lives in the
 * left panel, see AuthExperienceShell): OAuth first (Google/GitHub), then
 * email + password with an explicit terms checkbox and, when a Turnstile
 * site key is configured, Cloudflare's human check. The email-confirmation
 * state and the dolphin celebration for instant sessions stay as before.
 */
export function SignUpExperience() {
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [signupSent, setSignupSent] = useState(false);
  const [celebrateMsg, setCelebrateMsg] = useState<string | null>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const termsRef = useRef<HTMLInputElement>(null);

  // Once after hydration: what was already in the fields goes into state (lib/prefilled-input.ts).
  useEffect(() => {
    adoptPrefilledValue(emailRef.current, setEmail);
    adoptPrefilledValue(passwordRef.current, setPassword);
    adoptPrefilledCheck(termsRef.current, setTermsAccepted);
  }, []);

  const captcha = useTurnstile();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const parsed = schema.safeParse({ email, password });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid input");
      return;
    }
    // Before the captcha and before the network: the token is valid once, a rejected password must not burn it. The route checks the
    // same again; this is just the quick feedback.
    const weak = weakPasswordReason(password, email);
    if (weak) {
      setError(weakPasswordMessage(weak));
      return;
    }
    if (!termsAccepted) {
      setError("Please accept the terms of service first.");
      return;
    }
    if (captcha.missing) {
      setError(CAPTCHA_MISSING_MESSAGE);
      return;
    }

    setLoading(true);
    try {
      // The token is redeemed on the server in the same request that creates the account (shared/lib/auth-client.ts).
      const result = await postAuthAction({ action: "sign-up", email, password, next: nextPathFromLocation() }, captcha.token);
      if (!result.ok) {
        setError(result.message);
        captcha.refresh();
        return;
      }
      // With a confirmation mail there is no session yet: the hint about the inbox follows. Its resend button needs a fresh token.
      if (!result.session) {
        captcha.refresh();
        setSignupSent(true);
        return;
      }
      setCelebrateMsg("Account created");
    } finally {
      setLoading(false);
    }
  }

  async function handleResend() {
    setError(null);
    setInfo(null);
    if (captcha.missing) {
      setError(CAPTCHA_MISSING_MESSAGE);
      return;
    }
    setLoading(true);
    try {
      const result = await postAuthAction({ action: "resend", email, next: nextPathFromLocation() }, captcha.token);
      if (!result.ok) setError(result.message);
      else setInfo("Confirmation email sent again.");
      captcha.refresh();
    } finally {
      setLoading(false);
    }
  }

  if (signupSent) {
    return (
      <AuthExperienceShell
        panelTitle="Almost there."
        panelSub="One click on the link in your email and we'll get started."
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
              We sent a confirmation link to <span className="text-foreground">{email}</span>. Click it
              to activate your account.
            </p>
          </div>

          {info && (
            <div className="rounded-xl border border-success/30 bg-success/10 px-4 py-2.5 text-[13px] text-success">
              {info}
            </div>
          )}
          <FormError>{error}</FormError>

          <div className="flex justify-center">
            <TurnstileWidget {...captcha.widgetProps} />
          </div>

          <button
            type="button"
            onClick={handleResend}
            disabled={loading}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-border bg-surface font-medium text-foreground transition-colors hover:bg-surface-hover disabled:opacity-60"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            Resend email
          </button>

          <p className="text-[13px] text-secondary">
            Already confirmed?{" "}
            <Link href="/login" className="text-accent-text underline underline-offset-2">
              Sign in
            </Link>
          </p>
        </div>
      </AuthExperienceShell>
    );
  }

  return (
    <AuthExperienceShell
      panelTitle="Glad you're here."
      panelSub="I'm Finn. Tell me your idea and I'll turn it into a finished prompt."
      overlay={
        celebrateMsg && (
          <SuccessCelebration
            message={celebrateMsg}
            description="Glad you're here."
            onDone={() => {
              router.push(nextPathFromLocation());
              router.refresh();
            }}
          />
        )
      }
    >
      <div className="space-y-1.5">
        <h1 className="text-[2rem] font-bold leading-[1.1] tracking-tight text-foreground">
          Create your account
        </h1>
        <p className="text-[15px] font-light text-secondary">
          Free and open source. Three prompts are on me, after that you chat with your own AI key. The easiest is a
          free one from Google, which you can get right in the chat.
        </p>
      </div>

      <OAuthButtons />

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="signup-email" className="block text-[13px] font-medium text-foreground">
            Email
          </label>
          <Input
            ref={emailRef}
            id="signup-email"
            type="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="signup-password"
            className="block text-[13px] font-medium text-foreground"
          >
            Password
          </label>
          <PasswordInput
            ref={passwordRef}
            id="signup-password"
            placeholder={`Password (at least ${MIN_PASSWORD_LENGTH} characters)`}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            required
            minLength={MIN_PASSWORD_LENGTH}
          />
        </div>

        <label className="flex cursor-pointer items-start gap-2.5 text-[13px] leading-relaxed text-foreground/70">
          <input
            ref={termsRef}
            type="checkbox"
            checked={termsAccepted}
            onChange={(e) => setTermsAccepted(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-accent"
          />
          {/* Only the terms are accepted. The privacy policy is information, not a contract: having it "accepted" suggests consent although processing rests on the usage contract. */}
          <span>
            I accept the{" "}
            <Link href="/terms" className="text-accent-text underline underline-offset-2">
              terms of service
            </Link>
            . I have read the{" "}
            <Link href="/privacy" className="text-accent-text underline underline-offset-2">
              privacy policy
            </Link>
            .
          </span>
        </label>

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
              Create account
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </>
          )}
        </button>
      </form>

      <p className="text-center text-[13px] text-secondary">
        Already have an account?{" "}
        <Link href="/login" className="text-accent-text underline underline-offset-2">
          Sign in
        </Link>
      </p>
    </AuthExperienceShell>
  );
}
