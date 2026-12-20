// Stammt diese Sitzung aus einem Passwort-Reset-Link? Die Seite "Neues Passwort" fragt das, bevor sie das Formular
// zeigt: wer nur irgendeine Sitzung hat (offener Rechner, geteiltes Gerät, ein gestohlenes Session-Cookie, das für
// Skripte lesbar ist, weil createBrowserClient es lesen muss), soll dort kein neues Passwort setzen. GoTrue trägt in
// jedes JWT eine AMR-Liste (Authentication Methods Reference) ein, und daran erkennt die Seite, wie die Sitzung
// entstand.
//
// Die Prüfung gilt nur für diese Seite. Geschrieben wird mit `updateUser` direkt bei Supabase Auth, das jede Sitzung
// selbst aufrufen kann; die Schranke dort sind die Einstellungen "Secure password change" und "Require current password
// when updating" (docs/SETUP.md, "Changing the password", dort auch, was offen bleibt).
//
// ─── Welche AMR ein Reset-Link erzeugt, hängt vom Weg ab ────────────────────
// (Quelltext von supabase/auth, internal/api/verify.go, und der Browser-Test e2e/password-reset.spec.ts.)
//
//   - `{{ .ConfirmationURL }}` (PKCE): GoTrue gibt einen `code` aus, die Route tauscht ihn (exchangeCodeForSession).
//     Die Sitzung trägt `recovery`. Der Link geht aber NUR in dem Browser, der den Reset angefordert hat
//     (Code-Verifier-Cookie).
//   - `token_hash` + `type=recovery` (unsere Vorlage, supabase/templates/): die Route löst ihn mit verifyOtp ein.
//     Diesen Weg stellt GoTrue IMMER als `otp` aus, nie als `recovery`. Dafür geht der Link auf jedem Gerät, was bei
//     Mails der Normalfall ist (Mail am Handy öffnen, Reset am Rechner angefordert).
//
// ─── Warum `otp` akzeptiert wird, aber nur frisch ───────────────────────────
// Eine Sitzung mit `otp` entsteht durch einen Klick auf einen Mail-Link oder bei der Terminal-Anmeldung
// (server/cli-login/session.ts, deren Token im Terminal bleibt); im Browser bietet die App nur Passwort und OAuth, weder
// Magic Link noch OTP-Login. Ein Reset-Link wird unmittelbar nach dem Klick benutzt. Deshalb zählt `otp`
// nur, wenn es höchstens FRESH_OTP_WINDOW_MS alt ist: ein gestohlenes Cookie einer Sitzung, die vor Stunden per
// Mail-Link entstand, öffnet die Seite nicht. `recovery` gilt ohne Alter.

/** So lange nach dem Klick auf den Link darf die Seite "Neues Passwort" noch laden. */
export const FRESH_OTP_WINDOW_MS = 10 * 60 * 1000;

/** Die Uhren von GoTrue und Server gehen etwas auseinander: ein `otp` knapp in der Zukunft ist kein Betrug. */
const CLOCK_SKEW_MS = 60 * 1000;

/**
 * @param amr der `amr`-Claim des JWT: Liste von `{ method, timestamp }` (Sekunden)
 *   oder, nach RFC 8176, von Texten.
 * @param now Uhrzeit in Millisekunden, nur für Tests.
 */
export function isRecoverySession(amr: unknown, now: number = Date.now()): boolean {
  if (!Array.isArray(amr)) return false;
  return amr.some((entry: unknown) => {
    // Die Textform kennt keinen Zeitpunkt: nur `recovery` ist dort belegbar.
    if (typeof entry === "string") return entry === "recovery";
    if (typeof entry !== "object" || entry === null) return false;

    const { method, timestamp } = entry as { method?: unknown; timestamp?: unknown };
    if (method === "recovery") return true;
    if (method !== "otp") return false;
    if (typeof timestamp !== "number" || !Number.isFinite(timestamp)) return false;

    const age = now - timestamp * 1000;
    return age >= -CLOCK_SKEW_MS && age <= FRESH_OTP_WINDOW_MS;
  });
}
