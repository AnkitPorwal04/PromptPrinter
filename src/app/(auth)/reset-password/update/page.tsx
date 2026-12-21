import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthExperienceShell } from "@/features/auth/components/auth-experience-shell";
import { UpdatePasswordExperience } from "@/features/auth/components/update-password-experience";
import { isRecoverySession } from "@/features/auth/lib/recovery-session";
import { Mascot } from "@/shared/brand/mascot";
import { lacksSecondFactor } from "@/server/supabase/assurance";
import { createClient } from "@/server/supabase/server";

export const metadata = {
  title: "New password",
  alternates: { canonical: "/reset-password/update" },
};

// The recovery session is established by the callback right before this loads,
// so the page must always reflect the live cookie state, never a cached one.
export const dynamic = "force-dynamic";

export default async function UpdatePasswordPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Only a session from a reset link may change the password without the old one. Which sessions those are is in recovery-session.ts.
  const fromResetLink =
    Boolean(user) && isRecoverySession((await supabase.auth.getClaims())?.data?.claims.amr);

  // With a second factor set up, Supabase Auth requires AAL2 for a new password. Otherwise the user would see the form and fail only
  // on saving. The way back without a device lies on the same page.
  if (user && fromResetLink && (await lacksSecondFactor(supabase, user))) {
    redirect(`/login/second-factor?next=${encodeURIComponent("/reset-password/update")}`);
  }

  // Reached without a valid recovery session (link expired, opened directly, already used, or a session that doesn't come from a
  // reset link). Guide the user back to request a fresh link.
  if (!user || !fromResetLink) {
    return (
      <AuthExperienceShell>
        <Mascot state="sad" size={128} priority className="mx-auto" />
        <div className="space-y-1.5">
          <h1 className="text-[2rem] font-bold leading-[1.1] tracking-tight text-foreground">
            Invalid or expired link
          </h1>
          <p className="text-[15px] font-light text-secondary">
            This link no longer works. Please request a new one.
          </p>
        </div>
        <p className="text-[13px] text-secondary">
          <Link href="/reset-password" className="text-foreground hover:underline">
            Request a new link
          </Link>
        </p>
      </AuthExperienceShell>
    );
  }

  return <UpdatePasswordExperience email={user.email ?? ""} />;
}
