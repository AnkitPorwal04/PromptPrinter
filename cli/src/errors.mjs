import { ApiError, NetworkError } from "./api.mjs";
import { NotLoggedInError, SessionBusyError } from "./session.mjs";

/**
 * Turns a refusal into a sentence that helps. The program writes its own texts and names the address where to continue;
 * it only shows the server's text when it does not know the case.
 */
export function describeError(err, { t, server }) {
  const settings = `${server}/settings`;
  if (err instanceof NotLoggedInError) return t("loginAgain");
  if (err instanceof SessionBusyError) return t("busy");
  if (err instanceof NetworkError) return t("network");
  if (err instanceof ApiError) {
    if (err.status === 401) return t("loginAgain");
    if (err.kind === "byokRequired") return t("needKey", { url: settings });
    if (err.kind === "consentRequired") return t("needConsent", { url: `${server}/chats/new` });
    if (err.kind === "byokUnreadable") return t("keyUnreadable", { url: settings });
    if (err.status === 429) return t("rateLimited", { seconds: err.retryAfter ?? 60 });
    return t("generic", { detail: err.message });
  }
  return t("generic", { detail: err?.message ?? String(err) });
}
