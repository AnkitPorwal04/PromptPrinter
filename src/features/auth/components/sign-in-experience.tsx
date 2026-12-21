"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as z from "@/shared/lib/zod";
import { ArrowRight, Loader2 } from "lucide-react";
import { postAuthAction } from "@/shared/lib/auth-client";
import { AuthExperienceShell } from "@/features/auth/components/auth-experience-shell";
import { OAuthButtons } from "@/features/auth/components/oauth-buttons";
import { TurnstileWidget } from "@/shared/ui/turnstile-widget";
import { CAPTCHA_MISSING_MESSAGE, useTurnstile } from "@/shared/ui/use-turnstile";
import { FormError } from "@/shared/ui/form-error";
import { Input } from "@/shared/ui/input";
import { PasswordInput } from "@/shared/ui/password-input";
import { SuccessCelebration } from "@/shared/brand/success-celebration";
import { locationSearchParam, nextPathFromLocation } from "@/features/auth/lib/location-search";
import { adoptPrefilledValue } from "@/features/auth/lib/prefilled-input";

// Login validates an EXISTING password, so it deliberately checks only that
// something was typed — no length rule.
//
// It used to require 8 characters here, which is a client-side lockout waiting
// to happen: Supabase's own default minimum is 6, so an account created under a
// looser policy could already be refused by this form while its password was
// still perfectly valid at the auth server. Raising the signup/reset minimum to
// MIN_PASSWORD_LENGTH would have widened that gap to every account with an
// 8- or 9-character password. A length rule on a login form protects nothing
// anyway — the credential either matches or it doesn't, and only Supabase can
// say which.
const schema = z.object({
  email: z.string().email("Please enter a valid email address"),
  password: z.string().min(1, "Please enter your password"),
});

// /auth/callback distinguishes three cases rather than one: every failure used to land here with the same "auth_callback_failed"
// sentence, even an OAuth attempt cancelled at Google, which knows neither a confirmation nor a reset link, and for which
// "request a new one" is no sensible action.
function authCallbackErrorMessage(code: string | null): string | null {
  switch (code) {
    case "auth_callback_failed":
      return "The confirmation or reset link is invalid or has expired. Please request a new one below.";
    case "oauth_cancelled":
      return "Sign-in was cancelled. You can try again at any time.";
    case "oauth_failed":
      return "Sign-in didn't work. Try again, or sign in with your email and password.";
    default:
      return null;
  }
}

/**
 * Login, right column of the two-column auth layout (Finn lives in the left
 * panel, see AuthExperienceShell): OAuth first (Google/GitHub), then email +
 * password, plus Cloudflare's human check when a Turnstile site key is
 * configured, with the dolphin success celebration.
 */
export function SignInExperience() {
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [celebrateMsg, setCelebrateMsg] = useState<string | null>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  // Once after hydration: the page is statically rendered, only here is the address known (lib/location-search.ts), and what was in
  // the fields before goes into state (lib/prefilled-input.ts).
  useEffect(() => {
    adoptPrefilledValue(emailRef.current, setEmail);
    adoptPrefilledValue(passwordRef.current, setPassword);
    const callbackError = authCallbackErrorMessage(locationSearchParam("error"));
    if (callbackError) setError(callbackError);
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
    if (captcha.missing) {
      setError(CAPTCHA_MISSING_MESSAGE);
      return;
    }

    setLoading(true);
    try {
      // The token is redeemed on the server in the same request that signs in (shared/lib/auth-client.ts): the check can't be skipped from
      // here.
      const result = await postAuthAction({ action: "sign-in", email, password }, captcha.token);
      if (!result.ok) {
        setError(result.message);
        captcha.refresh();
        return;
      }
      if (result.mfaRequired) {
        router.push(`/login/second-factor?next=${encodeURIComponent(nextPathFromLocation())}`);
        return;
      }
      setCelebrateMsg("Signed in successfully");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthExperienceShell
      panelTitle="Good to see you again."
      panelSub="Your ideas are waiting. Let's dive back in."
      overlay={
        celebrateMsg && (
          <SuccessCelebration
            message={celebrateMsg}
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
          Welcome back
        </h1>
        <p className="text-[15px] font-light text-secondary">
          Sign in to your PromptPrinter workspace.
        </p>
      </div>

      <OAuthButtons />

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="login-email" className="block text-[13px] font-medium text-foreground">
            Email
          </label>
          <Input
            ref={emailRef}
            id="login-email"
            type="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between">
            <label htmlFor="login-password" className="text-[13px] font-medium text-foreground">
              Password
            </label>
            <Link
              href="/reset-password"
              className="text-[12.5px] text-tertiary transition-colors hover:text-foreground/80"
            >
              Forgot your password?
            </Link>
          </div>
          <PasswordInput
            ref={passwordRef}
            id="login-password"
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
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
              Sign in
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </>
          )}
        </button>
      </form>

      <p className="text-center text-[13px] text-secondary">
        No account yet?{" "}
        <Link href="/signup" className="text-accent-text underline underline-offset-2">
          Sign up
        </Link>
      </p>
    </AuthExperienceShell>
  );
}
