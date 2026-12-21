import { ApiError } from "./api.mjs";
import { DEFAULT_SERVER } from "./config.mjs";
import { NotLoggedInError } from "./session.mjs";
import { sanitize } from "./text.mjs";

/** One line about the account and, if the next turn could not run, the way to fix that. */
export function describeAccount(me, { t, server }) {
  const key = me.hasOwnKey ? t("keyOwn") : me.needsOwnKey ? t("keyNone") : t("keyServer");
  const line = t("account", {
    email: sanitize(String(me.email ?? "?")),
    plan: t("planFree"),
    key,
  });
  const hints = [];
  if (me.needsOwnKey) hints.push(t("needKey", { url: `${server}/settings` }));
  if (me.needsConsent) hints.push(t("needConsent", { url: `${server}/chats/new` }));
  return { line, hints };
}

/**
 * Which text names the recipient before `/pp --kontext`? With an own key, that key's provider. On the server key it names
 * Z.ai only if the default server says so itself (`serverModel`). Any other server (own installation, local model) or an
 * answer without that field gives the neutral sentence: nothing may be claimed here.
 */
export function recipientMessage(me, server) {
  if (me.hasOwnKey) return "kontextToOwn";
  return server === DEFAULT_SERVER && me.serverModel === "zai" ? "kontextToZai" : "kontextToServer";
}

/**
 * Signs this device out: the one session on the server, then the file. The file goes even if the server is unreachable,
 * because whoever signs out wants the token gone; the `local` result tells the caller the server session is still alive.
 */
export async function signOut({ auth, api, store }) {
  if (!(await store.load())) return "none";
  let result = "out";
  try {
    await auth.withToken((token) => api.logout(token));
  } catch (err) {
    if (!(err instanceof NotLoggedInError)) result = "local";
  }
  await store.clear();
  return result;
}

/** The account, or `null` if this server does not know the route yet. Other errors propagate. */
export async function fetchAccount({ auth, api }) {
  try {
    return await auth.withToken((token) => api.me(token));
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}
