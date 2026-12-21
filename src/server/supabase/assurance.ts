import "server-only";

// The second factor as a barrier. If an account has a confirmed factor, the session must also have proven it (AAL2 in the JWT).
// Which routes demand that is pinned by app/api/second-factor.routes.test.ts; see docs/SETUP.md, "Second factor".

type WithFactors = { factors?: { status: string }[] | null };

/** The session whose JWT is checked. The set of clients stays as small as the one method needed. */
type ClaimsClient = { auth: { getClaims(): Promise<{ data: { claims: { aal?: unknown } } | null }> } };

export function hasVerifiedFactor(user: WithFactors): boolean {
  return (user.factors ?? []).some((factor) => factor.status === "verified");
}

/**
 * Does this session lack the proof of the second factor? Always `false` for an account without a factor, and then without any
 * request: that is nearly every account. Without a readable JWT the proof counts as not given.
 */
export async function lacksSecondFactor(supabase: ClaimsClient, user: WithFactors): Promise<boolean> {
  if (!hasVerifiedFactor(user)) return false;
  const { data } = await supabase.auth.getClaims();
  return data?.claims.aal !== "aal2";
}
