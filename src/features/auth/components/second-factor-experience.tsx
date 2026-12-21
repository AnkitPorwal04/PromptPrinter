"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Loader2 } from "lucide-react";
import { AuthExperienceShell } from "@/features/auth/components/auth-experience-shell";
import { FormError } from "@/shared/ui/form-error";
import { createClient } from "@/shared/supabase/client";
import { Input } from "@/shared/ui/input";
import { nextPathFromLocation } from "@/features/auth/lib/location-search";
import { adoptPrefilledValue } from "@/features/auth/lib/prefilled-input";

/** A code from the app has six digits; anything else drops out while typing. */
function codeDigits(value: string): string {
  return value.replace(/\D/g, "").slice(0, 6);
}

/**
 * The second step of sign-in (/login/second-factor): the code from the authenticator app, or a recovery code if the device is gone.
 * The proxy sends every app page here as long as the session has not proven the factor. If the session doesn't need the step at
 * all (no factor, already confirmed), it continues at once.
 */
export function SecondFactorExperience() {
  const router = useRouter();

  const [mode, setMode] = useState<"code" | "recovery">("code");
  const [code, setCode] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const codeRef = useRef<HTMLInputElement>(null);

  // Once after hydration: a code already typed goes into state (lib/prefilled-input.ts).
  useEffect(() => {
    adoptPrefilledValue(codeRef.current, (value) => setCode(codeDigits(value)));
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function check() {
      const res = await fetch("/api/auth/mfa").catch(() => null);
      if (cancelled || !res) return;
      const next = nextPathFromLocation();
      if (res.status === 401) {
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- intended: full reload, there is no session
        window.location.href = `/login?next=${encodeURIComponent(next)}`;
        return;
      }
      const body = (await res.json().catch(() => null)) as { needsVerification?: boolean } | null;
      if (!cancelled && res.ok && body && !body.needsVerification) router.replace(next);
    }
    void check();
    return () => {
      cancelled = true;
    };
  }, [router]);

  async function send(payload: Record<string, string>) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/mfa", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        router.replace(nextPathFromLocation());
        router.refresh();
        return;
      }
      const body = (await res.json().catch(() => null)) as { detail?: string } | null;
      setError(body?.detail ?? "That didn't work. Please try again.");
    } catch {
      setError("Can't reach the server. Please check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (mode === "code") void send({ action: "verify", code });
    else void send({ action: "recover", recoveryCode });
  }

  function switchMode(target: "code" | "recovery") {
    setMode(target);
    setError(null);
  }

  async function signOut() {
    try {
      await createClient().auth.signOut({ scope: "local" });
    } catch {
      // If signing out fails, the sign-in page shows the way here again.
    }
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- intended: full reload without a session
    window.location.href = "/login";
  }

  const canSubmit = mode === "code" ? /^\d{6}$/.test(code) : recoveryCode.trim().length > 0;

  return (
    <AuthExperienceShell panelTitle="Almost there." panelSub="Just the code from your app, then you're back in.">
      <div className="space-y-1.5">
        <h1 className="text-[2rem] font-bold leading-[1.1] tracking-tight text-foreground">One more step</h1>
        <p className="text-[15px] font-light text-secondary">
          {mode === "code"
            ? "Enter the six-digit code from your authenticator app."
            : "A recovery code turns off the second factor. You then set it up again in the settings."}
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {mode === "code" ? (
          <div className="space-y-1.5">
            <label htmlFor="mfa-code" className="block text-[13px] font-medium text-foreground">
              Code from the app
            </label>
            <Input
              ref={codeRef}
              id="mfa-code"
              value={code}
              onChange={(e) => setCode(codeDigits(e.target.value))}
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              className="font-mono tracking-[0.2em]"
            />
          </div>
        ) : (
          <div className="space-y-1.5">
            <label htmlFor="mfa-recovery" className="block text-[13px] font-medium text-foreground">
              Recovery code
            </label>
            <Input
              id="mfa-recovery"
              value={recoveryCode}
              onChange={(e) => setRecoveryCode(e.target.value)}
              placeholder="XXXX-XXXX-XXXX-XXXX"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              autoFocus
              className="font-mono"
            />
          </div>
        )}

        <FormError>{error}</FormError>

        <button
          type="submit"
          disabled={loading || !canSubmit}
          className="group flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60"
        >
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <>
              {mode === "code" ? "Confirm" : "Use code"}
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </>
          )}
        </button>
      </form>

      <div className="space-y-2 text-center text-[13px] text-secondary">
        {mode === "code" ? (
          <button
            type="button"
            onClick={() => switchMode("recovery")}
            className="touch-hit-y relative text-accent-text underline underline-offset-2"
          >
            Lost your device? Enter a recovery code
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => switchMode("code")}
              className="touch-hit-y relative text-accent-text underline underline-offset-2"
            >
              Back to the code from the app
            </button>
            <p>
              Lost the codes too? Write to me through the{" "}
              <Link href="/contact" className="text-accent-text underline underline-offset-2">
                contact form
              </Link>
              , from your account&apos;s email address.
            </p>
          </>
        )}
        <p>
          <button
            type="button"
            onClick={() => void signOut()}
            className="touch-hit-y relative text-tertiary transition-colors hover:text-foreground/80"
          >
            Sign out
          </button>
        </p>
      </div>
    </AuthExperienceShell>
  );
}
