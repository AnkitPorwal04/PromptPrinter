/**
 * Which pages embed a third party, and when a page change needs a new document.
 *
 * The content security policy releases Cloudflare Turnstile only for the paths that really load it (server/security/csp.ts). The
 * policy hangs on the RESPONSE the document came with, not on the address the browser currently shows. If Next.js changes the page
 * in the browser without reloading (link, `router.push`, redirect), the first page's policy continues to apply. Whoever goes from
 * the start page to /login keeps its policy without Turnstile, the script is blocked, and the page reports "The human check could
 * not be loaded". Likewise after signing out (back to /login).
 *
 * The path lists stand here, not in csp.ts, because they are also needed in the browser
 * (shared/providers/fresh-document-for-third-parties.tsx); csp.ts takes them from here. That the lists match the pages is pinned
 * by tests/guards/csp-third-parties.test.ts against the source.
 */
export type ThirdParties = { turnstile: boolean };

// Exact paths, no prefixes: /reset-password/update does NOT embed Turnstile (update-password-experience.tsx), /reset-password does.
const TURNSTILE_PATHS: readonly string[] = ["/login", "/signup", "/reset-password", "/contact"];

/** Which third parties the page under this path embeds. */
export function thirdPartiesFor(pathname: string): ThirdParties {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return {
    turnstile: TURNSTILE_PATHS.includes(path),
  };
}

/**
 * Does the page under `currentPath` need a third party that the policy of the document (loaded under `documentPath`) doesn't
 * release? Then only a new document helps. Not the other way round: a policy that allows more than the page needs does no harm.
 */
export function needsFreshDocument(documentPath: string, currentPath: string): boolean {
  const allowed = thirdPartiesFor(documentPath);
  const needed = thirdPartiesFor(currentPath);
  return needed.turnstile && !allowed.turnstile;
}
