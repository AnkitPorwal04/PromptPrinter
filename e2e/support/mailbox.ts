import { E2E_ORIGIN, localSupabase, stackSiteUrl } from "./env";

// The local stack's mailbox (Mailpit, `[local_smtp]` in supabase/config.toml). Mails that Supabase Auth "sends" locally land
// there instead of on the network. The test fetches the mail a human would get and follows its link.
// Like `localSupabase()` this module speaks only to the own machine: a Mailpit call to a foreign address would let the tests read or delete mails of a hosted service.

export type Mail = { id: string; subject: string; to: string[]; html: string; text: string };

function mailpitBase(): string {
  const configured = process.env.E2E_MAILPIT_URL;
  // Default: the same machine as the stack's API, port from the configuration.
  const raw = configured ?? `${new URL(localSupabase().url).protocol}//${new URL(localSupabase().url).hostname}:54324`;
  const url = new URL(raw);
  if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") {
    throw new Error(`E2E: Mailpit-Adresse ${url.origin} ist nicht lokal. Die Tests lesen nur das eigene Postfach.`);
  }
  return url.origin;
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${mailpitBase()}/api/v1${path}`, init);
  if (!res.ok) throw new Error(`E2E: Mailpit ${init?.method ?? "GET"} ${path} antwortete ${res.status}`);
  return (await res.json()) as T;
}

type SearchResult = { messages: { ID: string; Subject: string }[] };
type MessageResult = { ID: string; Subject: string; HTML: string; Text: string; To: { Address: string }[] };

/** Waits until a mail to `to` has arrived, and returns the newest. */
export async function waitForMail(to: string, { timeoutMs = 30_000 }: { timeoutMs?: number } = {}): Promise<Mail> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      const found = await api<SearchResult>(`/search?query=${encodeURIComponent(`to:${to}`)}`);
      if (found.messages.length > 0) {
        // Mailpit sorts the newest first.
        const message = await api<MessageResult>(`/message/${found.messages[0].ID}`);
        return {
          id: message.ID,
          subject: message.Subject,
          to: message.To.map((a) => a.Address),
          html: message.HTML,
          text: message.Text,
        };
      }
    } catch (error) {
      // Mailpit starts somewhat after the stack's API: keep trying briefly.
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(
    `E2E: keine Mail an ${to} nach ${timeoutMs} ms. ` +
      (lastError ? `Letzter Fehler: ${lastError instanceof Error ? lastError.message : String(lastError)}. ` : "") +
      'Läuft Mailpit? In supabase/config.toml muss `[local_smtp] enabled = true` stehen.'
  );
}

/** Clears the mails to `to`, so a later run never reads an old mail. */
export async function deleteMailsFor(to: string): Promise<void> {
  try {
    const found = await api<SearchResult>(`/search?query=${encodeURIComponent(`to:${to}`)}`);
    if (found.messages.length === 0) return;
    await fetch(`${mailpitBase()}/api/v1/messages`, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ IDs: found.messages.map((m) => m.ID) }),
    });
  } catch {
    // Cleaning up may never make a test red that would otherwise be green.
  }
}

/**
 * The mail's link to /auth/callback. The templates build it from the stack's site URL, never from `redirect_to`, which this
 * function checks along. `mail` is the address as it stands in the mail; `onTestServer` the same on the tests' server, which runs on another port.
 */
export function callbackLink(html: string): { mail: URL; onTestServer: string } {
  const mail = new URL(linkContaining(html, "token_hash="));
  const site = new URL(stackSiteUrl());
  if (mail.origin !== site.origin || mail.pathname !== "/auth/callback") {
    throw new Error(`E2E: der Link der Mail führt nach ${mail.origin}${mail.pathname}, nicht zu ${site.origin}/auth/callback.`);
  }
  return { mail, onTestServer: `${E2E_ORIGIN}${mail.pathname}${mail.search}` };
}

/** The address behind the first link in `html` that contains `fragment`. HTML characters are resolved. */
export function linkContaining(html: string, fragment: string): string {
  for (const match of html.matchAll(/href="([^"]+)"/g)) {
    const href = match[1].replaceAll("&amp;", "&");
    if (href.includes(fragment)) return href;
  }
  throw new Error(`E2E: kein Link mit "${fragment}" in der Mail.`);
}
