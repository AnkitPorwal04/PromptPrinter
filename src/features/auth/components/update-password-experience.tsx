"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Eye, EyeOff, Loader2 } from "lucide-react";
import { createClient } from "@/shared/supabase/client";
import { AuthExperienceShell } from "@/features/auth/components/auth-experience-shell";
import { FormError } from "@/shared/ui/form-error";
import { SuccessCelebration } from "@/shared/brand/success-celebration";
import { adoptPrefilledValue } from "@/features/auth/lib/prefilled-input";
import {
  MIN_PASSWORD_LENGTH,
  PASSWORD_TOO_SHORT_MESSAGE,
  isPasswordLongEnough,
  weakPasswordMessage,
  weakPasswordReason,
} from "@/shared/lib/password";
import { UNKNOWN_AUTH_ERROR } from "@/shared/lib/auth-errors";
import { failureText } from "@/shared/lib/read-problem";

const NETWORK_ERROR = "Can't reach the server. Please check your connection and try again.";

// Only known errors get their own sentence. Everything else is the wording of Supabase or the browser: English and not written for
// humans, so the generic sentence is shown there.
function translatePasswordError(error: { message: string; status?: number }): string {
  // Without a connection Supabase reports status 0 and the browser's sentence ("Failed to fetch").
  if (error.status === 0) return NETWORK_ERROR;
  const m = error.message.toLowerCase();
  if (m.includes("different from the old") || m.includes("should be different"))
    return "Your new password must be different from the old one.";
  if (m.includes("password should be"))
    return `Password too weak (at least ${MIN_PASSWORD_LENGTH} characters).`;
  if (m.includes("known to be weak")) return "This password is too weak. Please choose a different one.";
  if (m.includes("longer than 72")) return "That password is too long, 72 characters at most.";
  if (m.includes("rate limit")) return "Too many attempts, please wait a moment.";
  if (m.includes("session") || m.includes("expired") || m.includes("jwt"))
    return "Your session has expired. Please request the link again.";
  return UNKNOWN_AUTH_ERROR;
}

/**
 * Full-bleed "set a new password" screen, same animated backdrop as login. The
 * recovery session is already established by the callback; on success the dolphin
 * celebration plays and we land in the app.
 */
export function UpdatePasswordExperience({ email }: { email: string }) {
  const router = useRouter();
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [celebrate, setCelebrate] = useState(false);
  const nextRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);

  // Once after hydration: the server renders the form, what was already in the fields goes into state (lib/prefilled-input.ts).
  useEffect(() => {
    adoptPrefilledValue(nextRef.current, setNext);
    adoptPrefilledValue(confirmRef.current, setConfirm);
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!isPasswordLongEnough(next)) {
      setError(PASSWORD_TOO_SHORT_MESSAGE);
      return;
    }
    if (next !== confirm) {
      setError("The two passwords don't match.");
      return;
    }
    // Here the input goes straight to Supabase (updateUser), not through /api/auth: this check binds the app, not someone who calls the
    // Supabase API themselves. The same already holds for the minimum length.
    const weak = weakPasswordReason(next, email);
    if (weak) {
      setError(weakPasswordMessage(weak));
      return;
    }

    setLoading(true);
    try {
      const supabase = createClient();
      const { error: updateError } = await supabase.auth.updateUser({ password: next });
      if (updateError) {
        setError(translatePasswordError(updateError));
        return;
      }
      setCelebrate(true);
    } catch (err) {
      setError(failureText(err, { network: NETWORK_ERROR, fallback: UNKNOWN_AUTH_ERROR }));
    } finally {
      setLoading(false);
    }
  }

  const inputClasses =
    "h-11 w-full rounded-lg border border-border bg-surface px-3.5 pr-11 text-sm text-foreground placeholder:text-muted-foreground transition-colors duration-200 focus:outline-hidden focus:border-ring focus:ring-2 focus:ring-ring/20";

  return (
    <AuthExperienceShell
      panelTitle="We'll sort this out."
      panelSub="Set a new password and you're back in."
      overlay={
        celebrate && (
          <SuccessCelebration
            message="Password updated"
            onDone={() => {
              router.push("/chats/new");
              router.refresh();
            }}
          />
        )
      }
    >
      <div className="space-y-1.5">
        <h1 className="text-[2rem] font-bold leading-[1.1] tracking-tight text-foreground">
          Set a new password
        </h1>
        <p className="text-[15px] font-light text-secondary">
          Choose a new password for <span className="text-foreground">{email}</span>.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="new-password" className="block text-[13px] font-medium text-foreground">
            New password
          </label>
          {/* One shared visibility toggle for both fields, comparing two
              masked values you can't see helps nobody. */}
          <div className="relative">
            <input
              ref={nextRef}
              id="new-password"
              type={showPassword ? "text" : "password"}
              placeholder={`New password (at least ${MIN_PASSWORD_LENGTH} characters)`}
              value={next}
              onChange={(e) => setNext(e.target.value)}
              autoComplete="new-password"
              minLength={MIN_PASSWORD_LENGTH}
              required
              className={inputClasses}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center rounded-r-lg text-muted-foreground transition-colors hover:text-foreground"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="confirm-password"
            className="block text-[13px] font-medium text-foreground"
          >
            Confirm password
          </label>
          <input
            ref={confirmRef}
            id="confirm-password"
            type={showPassword ? "text" : "password"}
            placeholder="Repeat password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="new-password"
            minLength={MIN_PASSWORD_LENGTH}
            required
            className={inputClasses}
          />
        </div>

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
              Save password
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </>
          )}
        </button>
      </form>
    </AuthExperienceShell>
  );
}
