# CLAUDE.md, Projekt-Kontext für Claude-Code-Sessions

Diese Datei wird bei jedem Session-Start automatisch geladen. Sie soll dir
schnell Orientierung geben: was das Projekt ist, in welchem Zustand es steckt,
und nach welchen Regeln hier gearbeitet wird. Details stehen in [README.md](README.md) (Überblick),
[SETUP.md](docs/SETUP.md) (Setup, Deploy-Checkliste, Struktur), [DESIGN.md](docs/DESIGN.md)
und [DOCKER.md](docs/DOCKER.md), hier nur das Wesentliche.

## IST-Zustand

Gegenwart, keine Historie. Der Verlauf steht datiert in [docs/CHANGELOG-2026.md](docs/CHANGELOG-2026.md)
(*warum* etwas so ist: Entscheidungen, Messungen, entfernte Features; nach dem Stichwort suchen). Das
Zielmodell des Workspace-Umbaus bleibt [REDESIGN.md](docs/REDESIGN.md).

**Produkt**

- **Nav:** Chats | Projekte (Pillen-Umschalter in der Sidebar, einklappbar, Cookie
  `pp-sidebar`, Strg/⌘+B). Das Konto sitzt unten in der Sidebar (Einstellungen,
  Nutzung, Gespeicherte Prompts, Sprache, Hilfe). ⌘K ist die
  Befehlspalette, ohne sichtbaren Button (findet auch gespeicherte Prompts, `/prompts?open=<id>`; Aktionen: `shell/hooks/use-palette-actions.ts`). Login landet auf `/chats/new`.
- **Ein Chat (Finn):** eine gebündelte Rückfrage, nur zu dem, was für die Aufgabe zählt
  (Text: Leser, Ton, Länge; Software: Screens, Daten, Login), dann ein fertiger Prompt im Codeblock,
  der in jeder KI läuft. Systemprompt: `src/server/system-prompt.ts` (mit Test; die Regeln nutzt auch der
  Skill `/pp` in `skill/`, wörtlich kopiert die CLI in `cli/`, `cli-contract.test.ts`; Änderungen dort mitprüfen). Streaming per SSE, Antwort neu erzeugen,
  eigene Frage bearbeiten, Sprachmodus (Web Speech API), Fotos und Dateien als Anhänge (dauerhaft gespeichert). "Über mich" (Einstellungen, `profiles.about_me`, `shared/lib/about-me.ts`) geht als gekennzeichneter Block in jeden Zug (`api/chat/turn.ts`). Am fertigen Prompt: In ChatGPT/Claude öffnen (kopieren, Seite leer öffnen) und Probelauf (`api/test-run`, ohne Finns Systemprompt, nicht gespeichert).
- **Projekte sind Workspaces:** Anweisungen, Struktur (je nach `projects.type`
  allgemein oder Software, `shared/lib/project-kind.ts`), Dateien, mehrere Chats, das **Gedächtnis**
  (einmalige Analyse von Dateien, bei Software auch eines öffentlichen GitHub-Repos, Tabelle
  `project_brains`) und gespeicherte Prompts ("Ergebnisse", ohne Auto-Generieren), per Link teilbar (`/shared/<token>`, noindex, `server/prompt-share.ts`).
  Gespeicherte und geteilte Prompts füllen Platzhalter aus wie der Chat (`shared/ui/placeholder-form.tsx`); "Als Ausgangspunkt nutzen" öffnet einen neuen Chat mit `?from=<id>` (Text nur serverseitig geladen, RLS plus `user_id`, `server/start-from-prompt.ts`, ungesendet im Eingabefeld); "Für Entwickler exportieren" baut JSON (OpenAI-kompatibel, Anthropic, Gemini), curl, Python, JavaScript und `.prompt.md` im Browser (`shared/lib/prompt-export.ts`, Platzhalter erst dort zu `{{name}}`). **Versionen:** `saved_prompts.outputs` bleibt die aktuelle Fassung (CLI, MCP, Teilen, Export lesen nur sie), den Verlauf schreibt allein ein Trigger in `saved_prompt_versions` (0061, `docs/SETUP.md`, "Versionen gespeicherter Prompts"). Speichern im selben Chat oder in einem Chat aus "Als Ausgangspunkt nutzen" fragt "Als neue Version" oder "Als neuen Prompt" (Kandidat: `server/prompt-version-target.ts`, `saved_prompts.conversation_id`, `conversations.source_prompt_id`); an der Karte Text bearbeiten (`prompt-text-editor.tsx`), Verlauf mit Wort-Diff ohne Paket (`shared/lib/word-diff.ts`) und Wiederherstellen (`prompt-history.tsx`). Der Vergleich im Probelauf (Paket 3) wartet auf Kasum.
- **Kostenlos, ein Plan (Free, `shared/lib/plans.ts`):** drei Gratis-Prompts auf dem Server-Key (`server/free-trial.ts`, Redis, je IP und Tag
  begrenzt, eigenes Tagesbudget), danach nur mit eigenem Key (der Key-Assistent führt im Chat-Hinweis und in
  den Einstellungen zu einem Gratis-Gemini-Key), Projekt-Grenze 3. **BYOK** (Anthropic, OpenAI, Gemini am Key-Format erkannt, dazu jeder
  OpenAI-kompatible Endpunkt) hebt das Chat-Limit auf. Admins (`profiles.is_admin`): Server-Key und Projekte ohne Grenze.
  Bezahlung gibt es nicht (seit 2026-11-19, Stand davor im Tag `v1-saas`); `/usage` zeigt Projekte, Gratis-Prompts und den eigenen Key.
- **Sprachen:** Website, Hilfe, Anmeldeseiten, Rechtstexte, Auth-Mails, Metadaten und `llms.txt` sind englisch, ohne Sprachwahl (Kasums Entscheid 2026-11-30: Reichweite; ersetzt die alte Regel "Website bleibt deutsch"); die deutschen Adressen leiten dauerhaft weiter (`GERMAN_PATHS` in `next.config.ts`, `redirects.test.ts`). Neue Texte dort englisch, natürlich statt Wort für Wort, britische Schreibung wie im README. Die eingeloggte App gibt es auf en/de/fr/it/es
  (`src/shared/i18n/messages/`): Englisch ist Standard für alle ohne gewählte Sprache, Konten von vor dem 2026-12-01 behalten Deutsch (`defaultLocaleFor` in `server/i18n.ts`); eine öffentliche Seite mit einer Komponente aus dem App-Wörterbuch legt einen `I18nProvider` mit `messagesFor("en")` darum (wie `/shared/<token>`). Finn antwortet in der Sprache, in der jemand schreibt, ohne Anhaltspunkt englisch (Systemprompt). Die Rechtstexte gibt es nur englisch: von der KI übersetzt, Inhalt unverändert, ohne juristische Prüfung (Kasums Entscheid 2026-11-30); `LEGAL.lastUpdated` steht britisch ("30 November 2026"), die Sitemap liest es über `shared/lib/english-date.ts`. Englisch sind auch `docs/SETUP.md`, `docs/DOCKER.md`, `SECURITY.md`, das GitHub-Wiki und die Label-Beschreibungen (seit 2026-12-20): dort englisch weiterschreiben. Das README ist englisch (Gesicht des Open-Source-Projekts, Bilder in `docs/readme/`): wer Funktionen, die Wege zum Ausprobieren oder die Lizenz ändert, zieht es mit, ohne Pro, Preise und Bau-Tools, Zahlen nur gemessen.
- **Öffentlich:** Landing (Hero, HowItWorks, ProductShowcase, FinalCTA), `/open-source` (kostenlos und Open Source, ohne Preis; `/pricing` und `/pro-bald` leiten dorthin), `/skill` (der Skill `/pp` aus `skill/` zum Herunterladen als ZIP aus `public/skill/` mit SHA-256, Kasten oben, keine Messung auf der Seite; `skill-data.ts`, der Test daneben rechnet die Prüfsumme nach), `/terminal` (Header "CLI", `/cli` ist die Geräte-Anmeldung, dazu der Weg ohne Konto mit `--local`) und `/mcp` für die Terminal-App und ihren MCP-Server (Befehle in `terminal-data.ts`, `NPM_PUBLISHED` true: das Paket liegt als `promptprinter` auf npm, der MCP-Server im offiziellen MCP-Register, `cli/server.json`),
  Hilfe `/docs` (mit "Self-hosting", Befehle in `self-hosting.ts`, gegen `docs/SETUP.md` getestet), `/about`, `/contact` (mit Formular, `/api/contact` über Resend), `/compare` mit vier Vergleichen, `/tasks` mit fünf Aufgabenseiten (Beispiel-Prompts von Hand nach Finns Regeln, keine Messwerte), die Prompting-Anleitung `/prompt-engineering` (elf Kapitel, Daten in `features/marketing/lib/guide-nav.ts`, Aussagen nur mit Quellen der Anbieter aus `guide-sources.ts`, Finn-Szenen in `public/guide/`; eigene Route, nicht im Kopf; Hülle `guide-shell.tsx` im Layout: Seitenleiste am linken Rand zum Zuklappen, Kapitel mit aufklappbaren Abschnitten, nichts gespeichert, Abstand zum Kopf in `e2e/guide.spec.ts`) und die
  Rechtstexte (`/legal-notice`, `/terms`, `/privacy`, `/cookies`, `/acceptable-use`; `/rueckerstattung` leitet auf `/terms`). Dass PromptPrinter Open Source ist, steht auf Landing, `/open-source`, `/about`, `/terminal`, in der Hilfe und in `llms.txt` (Links aus `features/marketing/lib/open-source.ts`, Guard `open-source-pages.test.ts`).
- **Entfernt, nicht wiederherstellen:** Bezahlung und Pro (Lemon Squeezy, Checkout, Webhook, Kundenportal, `/billing` und `/plans` leiten auf `/usage`), die Generierungs-Pipeline (`/api/generate`,
  Paket-Prompts, 10-Tab-Ergebnisse), Modus-Wahl, Ziel-Tool-Auswahl, Erst-Login-Tour,
  Topbar, Profilbild-Upload, `/features`, die Sektionen Problem, ExampleOutput,
  Integrations, FeaturesGrid und PricingBridge. Gründe im Changelog.

**Technik**

- **Modellzugang** nur in `src/server/llm/` (Einstieg `index.ts`). Z.ai (Standard `glm-4.5-air`, bleibt so: Kasums Entscheid 2026-11-08 nach dem Vergleich mit glm-5.3-flash, nicht wieder vorschlagen; Modelle, die immer denken, über `zaiThinkingParams`) und
  Gemini auf dem Server, Anthropic und OpenAI nur per BYOK. **Selbst betrieben:** `SELF_HOSTED=1` (`server/self-hosted.ts`, nie auf Vercel) macht Upstash optional, erlaubt einen lokalen `LLM_BASE_URL` (OpenAI-kompatibel, etwa Ollama; BYOK-Endpunkte bleiben gesperrt) und hebt darauf Plan und Gratis-Rahmen auf; ohne den Schalter gilt alles wie auf promptprinter.app (`tests/guards/self-hosted-strict.test.ts`, docs/SETUP.md "Self-hosting"). Ohne Key antwortet der
  Chat im Stub-Modus, nur in Entwicklung (`next start` verweigert ihn). Der Server-Key-Pfad (Z.ai) verlangt vorher die Zustimmung des Kontos (`server/consent.ts`, `app_metadata.zai_consent`, Chat und Projekt-Gedächtnis; Hinweistext geändert: `ZAI_CONSENT_VERSION` hochsetzen).
  `llm-retry.ts` wiederholt vorübergehende Fehler (3 Versuche), `llm-failover.ts`
  weicht bei einem Ausfall von Z.ai auf Gemini aus (nur mit beiden Server-Keys,
  Leistungsschalter in Redis, eigenes Tagesbudget; **bewusst aus**: es gibt keinen
  `GEMINI_API_KEY`, Entscheid 2026-10-15). Jeder Anbieter-Aufruf geht
  durch diese Hüllen. Jeder Zug hat eine Gesamtfrist über alle Versuche und den Failover (`turnDeadline`, 270 s, spätestens 285 s nach Beginn der Anfrage). Jeder Weg wertet den Abschlussgrund aus (`llm/finish.ts`): nicht zu Ende → `done.truncated` und „Gekürzt“ an der Antwort (nur in der laufenden Ansicht), Inhaltsfilter und gemeldete Fehler → wie ein Fehler.
- **Auth:** Supabase. Die anonymen Aktionen (Anmelden, Registrieren, Reset) laufen
  über `/api/auth` mit serverseitiger Turnstile-Prüfung. **Supabases eigenes CAPTCHA bleibt aus** (ein Token ist
  einmal einlösbar), bis Kasum umschaltet: Schalter `AUTH_CAPTCHA_VIA_SUPABASE`, gebaut und aus (`docs/SETUP.md`, "Umschalten"). Reset und Bestätigung laufen über `/auth/callback` (`token_hash` + `type`,
  `src/features/auth/lib/recovery-session.ts`), die Mail-Vorlagen liegen in
  `supabase/templates/` und bauen den Link fest aus der Site URL, nie aus `.RedirectTo` (`docs/SETUP.md`, "Auth emails" und "Changing the password"). **Zweiter Faktor:** optional, TOTP über Supabase MFA; mit Faktor verlangen App-Seiten und jede Cookie-Route mit Kontodaten AAL2 (neue Route: `second-factor.routes.test.ts`), Terminal-Sitzungen und RLS nicht (`docs/SETUP.md`, "Second factor"). Anmelden, Registrieren und zweiter Faktor sind statisch mit Formular im HTML: kein `useSearchParams`, `next` und `error` liest der Browser in Handlern und Effekten (`features/auth/lib/location-search.ts`), vorher Eingetragenes übernimmt `prefilled-input.ts` (auch auf `/reset-password` und `/reset-password/update`).
- **Daten:** Supabase (Irland, `eu-west-1`), RLS auf allen Tabellen, `anon` ohne
  Rechte, und die Rechte jeder Tabelle sprechen die Migrationen selbst aus (`revoke all`, dann `grant`, 0065). Gedächtnis, Anhänge und die eigenen API-Keys schreibt nur der Server (Service-Role, Keys seit 0060). Die Projekt-Grenze und die Obergrenzen je Konto stehen in der Datenbank, weil der Browser direkt schreibt (`docs/SETUP.md`, "Limits per account"; Zahlen auch in `plans.ts`, `account-ceilings.test.ts`).
  Migrationen 0001 bis 0065 in `supabase/migrations/`, alle in Produktion (0063 bis 0065 am 2026-11-29, 0061 und 0062 am 2026-11-21,
  nach Kasums Ja; 0061 vor dem Code, der sie liest; 0001 von Hand eingespielt, fehlt in der Migrationsliste der Datenbank).
  Ein Join über Transition-Tabellen läuft nur per `EXECUTE`, wie in 0061 und 0062 (`migrations.test.ts`, Changelog 2026-11-21).
- **Betrieb:** Vercel (Funktionen in `dub1`, Node 24), Upstash Redis (Ratenlimit,
  Gratis-Rahmen, Tagesbudget, Failover-Schalter), strukturierte Logs
  (`src/server/observability`), `/api/health`. Der Alarm-Webhook ist gebaut, bewusst
  ohne URL (Entscheid 2026-10-15). `GITHUB_TOKEN` ist gesetzt. Sicherheitsprotokoll: Tabelle `security_events`, nur zum Anhängen, 180 Tage per `pg_cron` (`docs/SETUP.md`). Sicherheitsmeldungen: `SECURITY.md`, per Mail an die Adresse aus `legal.ts`.
- **Terminal-Anmeldung (Server-Teil der Terminal-App):** Geräte-Code unter `src/app/api/cli/`, Bestätigungsseite `/cli`,
  Bearer neben dem Cookie nur im Chat, in `api/cli/me` und in den Leserouten `GET /api/cli/prompts` und `/api/cli/prompts/[id]` für den MCP-Server des Programms (gespeicherte Prompts; `createClientForRequest`, Guard `bearer-routes.test.ts`); das Programm liegt in `cli/` (eigenes Paket, CI `cli.yml`; ändert sich eine Datei aus `cli/contract/pins.json`, schlägt `cli-contract.test.ts` an: `cli/` nachziehen, dann `node cli/scripts/check-contract.mjs --update`). Migration 0050
  und Code sind in Produktion. Entscheid #228: echte Supabase-Sitzung, kein eigener Token-Typ; `cli_sessions` macht sie sichtbar, einzeln widerrufbar und höchstens 30 Tage gültig. Verlauf: Changelog 2026-10-29 und 2026-11-02.
- **Ladezeit-Messung:** Vercel Speed Insights, `<SiteSpeedInsights />` im Root-Layout (`src/shared/providers/site-speed-insights.tsx`),
  nur im Produktions-Build auf Vercel (`measuresSpeed`: `VERCEL` gesetzt, eine eigene Installation lädt nichts). Adressen werden vor dem Senden gekürzt (`src/shared/lib/speed-insights-event.ts`: Query und
  Fragment weg, jede UUID wird `[id]`, der Link-Code geteilter Prompts `[token]`). Skript und Messwerte laufen über `'self'`; **wer `scriptSrc` oder `endpoint` auf einen
  fremden Host stellt, zieht `src/server/security/csp.ts` mit** (`csp.test.ts`). Genannt in Datenschutz (Ziffern 2, 3, 4,
  6) und `/cookies` (Ziffern 1, 3), wer ändert, was gesendet wird, zieht beide Texte mit. Kein Env-Wert, kein
  Dashboard-Schalter. Kosten, Grenzen, Prüfung: `docs/SETUP.md`, "Geschwindigkeitsmessung", Changelog 2026-10-06.
- **Qualität:** das Gate (siehe "Befehle"), Guards in `tests/guards/` (Schichten,
  Routen, Cookies, SEO, Kontrast, Node-Version, Mail-Vorlagen, Dependabot, zod-Import, Workflows),
  Browser-Smoketests `e2e/` gegen einen lokalen Supabase-Stack mit Postfach. CI: `ci.yml` (jeder PR und `main`, ein Lauf je Commit, nach dem Build `check-css-chunks.mjs`: genau ein Stylesheet),
  `e2e.yml`, `e2e-prod.yml` (Produktionsaufbau), `docker.yml`, `audit.yml` (täglich, meldet per Issue), `cli.yml` und `skill.yml` (Node 22 und 24 auf drei Systemen, die einzige erlaubte Matrix in `node-version.test.ts`); `permissions: contents: read`, Actions an
  Commit-SHAs (`workflows.test.ts`, dazu die Repo-Einstellung `sha_pinning_required`). Dependabot wöchentlich, seine PRs nie per Auto-Merge. Node 24 überall (`.nvmrc`).
- **Keine Embeddings, bewusst.** Begründung und die Bedingung, unter der sich das
  ändern würde: [docs/SETUP.md](docs/SETUP.md), Abschnitt "Project memory".

**Offen** (Quellen: Vault, `02 Projekte/PromptPrinter/`: Betriebs-Audit 2026-10-04,
Auth-Mails Plan 2026-10-06; Stand der Umsetzung je Punkt im Changelog)

- **Kritisch, nicht Teil der M-Punkte:** K1 Backup und Tarife (Supabase Free, Vercel Hobby),
  K2 Alarm-Webhook (bewusst nicht eingerichtet). K3 (der Bezahlweg) entfällt mit der Bezahlung.
- **Wartet auf Kasum:** `RESEND_API_KEY` in Vercel für das Kontaktformular (docs/SETUP.md, "Contact form"); Entscheid zum Fehler-Tracker; der Eintrag bei AlternativeTo (#249, braucht sein Konto; Future Tools am 2026-11-03 eingereicht); **ab Februar 2027** die Search-Console-Zahlen der Aufgabenseiten (`/tasks`, bis 2026-11-30 `/aufgaben`) ins Changelog; die englischen Auth-Mail-Vorlagen und Betreffe aus `supabase/templates/` und `supabase/config.toml` im Supabase-Dashboard einfügen (Stand 2026-11-30: im Repo englisch, im Dashboard noch deutsch);
  **Auth-Mails** (Resend, 2026-10-15 eingerichtet: Domain verifiziert, SMTP und Vorlagen im
  Dashboard, `_dmarc` angelegt, Reset mit eigener Adresse am 2026-11-29 geprüft, **mit fremder nie**, "Confirm email" bleibt aus): Test mit fremder
  Adresse (Resend steht seit 2026-10-15 im Datenschutz, PR #103); **nach dem Ausbau der Bezahlung:** in Vercel `NEXT_PUBLIC_LEMONSQUEEZY_CHECKOUT_URL` und `LEMON_SQUEEZY_*` löschen, bei Lemon Squeezy Produkt und Live-Webhook archivieren, alte Zeilen mit `profiles.plan = 'pro'` (der Trigger `enforce_project_cap` nimmt sie von der Projekt-Grenze aus) per Update oder Migration auf Free.
- **Juristisch zu prüfen (Aufwand bewusst klein, Entscheid 2026-10-17: Hobby- und Lernprojekt ohne Werbung, kein Jurist, keine Verträge, kein EU-Vertreter nach Art. 27 DSGVO und DSA Art. 13, keine Angebote einholen, nicht wieder vorschlagen; die Seite soll vor allem gut aussehen und laufen):** Übermittlung an Z.ai (Antwort auf Kasums Mail steht aus), Sprachmodus
  (Google/Microsoft), Speed Insights (Aufbewahrung bei Vercel nicht belegt), Resend (Region Irland gegen Vertrag USA),
  Supabase (Vertragspartner Pte. Ltd. Singapur, Daten in Irland), jeder weitere
  Empfänger (Fehler-Tracker), Datenschutz Ziffer 6 (nennt bis zu 45 Tage, die Zähler des Gratis-Rahmens leben 400 Tage); die Punkte R-1 bis R-17 stehen im Vault (Rechts-Audit 2026-09-28, Stand 2026-10-17).
- **Speed Insights:** am 2026-10-07 keine Messwerte (kaum echte Besuche). **Suche:** Search Console (Domain-Property, TXT-Eintrag in Vercel DNS) und Bing seit 2026-11-03, beide mit Sitemap ("Erfolgreich", 34 Seiten); am 2026-11-06 waren 21 der 34 bei Google indexiert, keine aus technischem Grund ausgeschlossen (#246). **Über 400 Zeilen:** nur `hero.tsx` (Nicht-anfassen-Liste),
  Obergrenzen in `tests/guards/file-size.test.ts`.

## Was ist PromptPrinter?

SaaS-Tool mit einem **KI-gestützten Chat** (Finn), das aus einer Idee den fertigen
Prompt macht, für **jede KI und jede Aufgabe** (Dokument, Webseite, Datenbank,
Sicherheitsprüfung, Plan, ...). Kernversprechen: ein guter erster Prompt statt
Nachbesserungsrunden. Finn stellt in einer gebündelten Rückfrage nur die Dinge, die
für diese Aufgabe zählen (die Ziel-KI nur, wenn sie den Prompt verändert), danach
kommt der fertige Prompt. Solo-/Indie-Projekt, ein Gründer.

> **Seit 2026-10-11 keine Zielgruppe "Vibe-Coder" und keine Bau-Tools (Lovable,
> Cursor, v0 ...) mehr als Versprechen**, weder in Texten noch im Systemprompt.
> Kasums Entscheid, Begründung im Changelog. Neue Texte nennen keine Bau-Tools.

**Stack:** Next.js 16 (App Router) · React 19 · TypeScript strict · Supabase
(Auth/DB/RLS) · Z.ai/GLM (primär) + Gemini (`@google/genai`, sekundär) ·
Tailwind 4 (HSL-Token-System in `globals.css`) · Framer Motion · next-themes · Vitest · Docker.

## ⚠️ Wichtig zu wissen, bevor du loslegst

1. **Modell-Provider: Z.ai (GLM) ist der Standard, Gemini der Zweit-Provider und
   Failover, dazu BYOK.** Der komplette Modellzugriff steckt in
   [`src/server/llm/`](src/server/llm/index.ts). Auswahl: eigener Key des Nutzers →
   `ZAI_API_KEY` (Standard `glm-4.5-air`, über `ZAI_MODEL` änderbar) →
   `GEMINI_API_KEY` → **Stub-Modus** (nur in Entwicklung, der Flow bleibt ohne Key
   testbar). Ein eigener Key ([`byok.ts`](src/server/byok.ts), Tabelle
   `user_api_keys`, verschlüsselt mit `API_KEY_ENCRYPTION_SECRET`) übersteuert den
   Server-Key komplett und hebt das Chat-Limit auf. Routen sprechen nie direkt mit
   einem Provider-SDK, und kein Aufruf geht an `llm-retry.ts` und `llm-failover.ts`
   vorbei.
2. **Es gibt keine Bezahlung.** Lemon Squeezy, Checkout, Webhook, Kundenportal und der Pro-Plan sind aus
   dem Code entfernt (2026-11-19), der Stand davor liegt im Tag `v1-saas`. `PlanKey` ist nur `"free"`;
   `profiles.plan` und die Abo-Spalten bleiben in der Datenbank (`subscriptions` hat Migration 0043 entfernt), der
   Code liest den Plan nicht (eine alte Zeile mit `'pro'` ist Free). `api/cli/me` liefert `plan` weiter, für die Terminal-App.
3. **Env-Dateien nicht verwechseln:** `npm run dev` liest `.env.local`, der
   Prod-Docker-Container liest `.env` (via `env_file` in
   `docker-compose.prod.yml`). Das `--env-file .env.local` im Compose-Befehl steuert
   nur die `${VAR}`-Interpolation, nicht die Laufzeit-Variablen des Containers. Ein
   API-Key muss je nach Workflow in der richtigen Datei (oder beiden) stehen.
4. **`docker-compose.yml` ist der Dev-Stack, nicht Produktion.** Produktion braucht
   zwingend `-f docker-compose.prod.yml` (siehe [DOCKER.md](docs/DOCKER.md)); der
   blanke `docker compose up --build` baute früher stillschweigend das strikte
   Produktions-Image und brach ohne Upstash und Verschlüsselungs-Secret beim Start ab.

## Befehle

```bash
npm run dev          # Dev-Server (http://localhost:3000)
npm run typecheck    # tsc --noEmit
npm run lint         # eslint . --max-warnings 0
npm run test         # vitest run
npm run build        # Production-Build (standalone)
npm run test:e2e     # Browser-Smoketests, braucht Docker + `supabase start` (docs/SETUP.md)
```

**Quality-Gate, vor JEDEM Commit muss das komplett grün sein:**

```bash
npm run audit:gate && npm run typecheck && npm run lint && npm run test && npm run build
```

- Die [CI](.github/workflows/ci.yml) fährt dieselbe Kette bei jedem PR (Stand nach dem Merge)
  und bei jedem Push auf `main`; ein Branch ohne PR hat keinen Lauf (Weg: `workflow_dispatch`). Der Audit steht dort VOR allem anderen: schlägt er an,
  laufen die übrigen Schritte nicht. Deshalb gehört er ins lokale Gate.
- **`audit:gate` ist `npm audit --audit-level=high`, nach Baum getrennt**
  ([`scripts/audit-gate.mjs`](scripts/audit-gate.mjs), Entscheid 2026-10-20). Ein Fund im
  ausgelieferten Baum (`npm audit --omit=dev`) blockiert immer, **ohne Ausnahmen und ohne
  Fristen**. Ein Fund nur in einem Entwicklungswerkzeug blockiert, wenn es eine gepatchte
  Version gibt (dann anheben), und wird nur **gemeldet**, wenn keine gepatchte Version
  existiert (der Bereich des Pakets im Bericht ist `*`). Aktuell (Lauf am 2026-12-01): nichts gemeldet, `npm audit` meldet 0
  (`minimatch` 11 per Override, Falle im `//overrides` von `package.json`; den Dev-Fund `picomatch`, GHSA-fc5q-39xc-vjpf, hat GitHub am 2026-11-18 zurückgezogen). Es gibt keine Ausnahmeliste
  mehr, also auch kein Ablaufdatum, das jemand vergessen kann; die Bedingung prüft das Gate bei jedem
  Lauf selbst. Funde unter "high" blockieren nicht: dafür Dependabot-Alarme und `audit.yml` lesen.
- **Die Schritte des Gates nie durch `| tail` oder `| head` leiten.** Eine Pipe gibt
  den Exit-Code des letzten Befehls zurück, und der ist immer 0: ein roter
  `npm audit` sah so einen Lauf lang grün aus. Ausgabe in eine Datei schreiben und
  den Exit-Code des Schritts selbst prüfen.
- **Beim lokalen Build die Platzhalter wie die CI setzen**
  (`NEXT_PUBLIC_SUPABASE_URL=https://placeholder.supabase.co`,
  `NEXT_PUBLIC_SUPABASE_ANON_KEY=placeholder-anon-key`), sonst zieht der Build die
  echte `.env.local`.
- **Vor dem Gate zwischen Branches `.next` leeren** (`rm -rf .next`): es hält Typen
  für Routen, die es auf dem anderen Branch nicht gibt, und der Typecheck scheitert
  daran.
- **Bricht der Build mit `ENOENT … .next/…` ab,** läuft parallel ein Dev-Server:
  `next dev` und `next build` teilen sich `.next`. Dev-Server stoppen, Build
  wiederholen. Ein Wettlauf, keine kaputte Zustandsdatei, deshalb bewusst kein
  `prebuild`, das `.next` löscht.
- **Testzeiten plötzlich in Minuten statt Millisekunden:** zuerst den Rechner prüfen (Standby), nicht den Code.
- **Browser-Tests** laufen gegen einen lokalen Supabase-Stack (Ablauf in
  [SETUP.md](docs/SETUP.md), "End-to-end tests"). Startet Docker Desktop nicht,
  belegt der E2E-Lauf der CI denselben Commit. Hilfsskripte für Patches lieber mit
  dem Write-Werkzeug in den Scratchpad schreiben als als langes Heredoc.

## Arbeitsregeln (verbindlich)

- **Git-Staging immer explizit per Dateiname**, nie `git add .` / `git add -A`.
- **Gate vor jedem Push** (siehe oben), alles grün. Je Commit reichen Typecheck und die
  betroffenen Tests, der volle Lauf dauert Minuten und die CI wiederholt ihn.
- **Commit-Trailer:** `Co-Authored-By: Claude <aktuelles Modell> <noreply@anthropic.com>`.
- **Git-Arbeitsweise** (Kasum 2026-10-19: "schlau committen, pushen, Branches anlegen"), GitHub Flow:
  - **Nie direkt auf `main`.** Ein Branch je **Arbeitsgang oder Thema** (`fix/…`, `feat/…`,
    `docs/…`, `ci/…`), **nicht je Issue, nicht je Commit**: zusammengehörige Korrekturen
    kommen als mehrere Commits auf einen Branch und in einen PR. Eigener Branch nur für
    Unabhängiges, das getrennt zurückgenommen oder aufgehalten werden können muss (Migration,
    riskanter Umbau). Kurz leben lassen (Stunden bis ein Tag), ein PR nach dem anderen.
  - **Commit** = eine stimmige Änderung (zum Beispiel ein Issue mit Test und Changelog), die
    Nachricht sagt warum, `Closes #n` schliesst das Issue beim Merge. Nicht winzig stückeln.
  - **Push** an Zwischenständen (fertiger Teil, vor dem PR, Ende der Sitzung), nicht nach jedem
    Commit, aber nie eine Sitzung mit ungepushten Commits beenden (Sicherung).
  - **Pull** (`git pull`) auf `main` vor jedem neuen Branch und nach jedem Merge, im Branch
    `git merge main`, wenn `main` weiterzog. **Nie force-pushen**, gepushte Branches nie
    rebasen. **Branches nie löschen**, lokal wie auf GitHub (kein `--delete-branch`).
- **Nach `main` nur per Pull Request mit "Rebase and merge"** (seit 2026-09-29). Ablauf:
  1. Branch von aktuellem `main` (`git pull` vorher), **nie vom vorherigen Feature-Branch**
     (die Commits auf `main` haben nach dem Rebase andere IDs).
  2. Committen, Gate grün, pushen, `gh pr create --base main` mit kurzer Beschreibung.
  3. Sofort `gh pr merge <nr> --rebase --auto`: GitHub mergt selbst, sobald die Pflichtprüfung
     „Typecheck · Lint · Test · Build“ durch ist. **Nicht auf die CI warten** (Kasum 2026-11-26): kein
     Timer, kein Nachsehen in Abständen; ein rotes Kreuz ist kein Notfall, beim nächsten Mal beheben.
  4. `git pull` auf `main`, dann der nächste Branch; ist der vorige PR noch nicht gemergt, nicht warten:
     von `origin/main` abzweigen, den Changelog wie immer erst nach `git merge origin/main`.

  Zwei offene Branches, die dieselbe Stelle ändern (etwa den Kopf von `docs/CHANGELOG-2026.md`),
  lassen sich nach dem ersten Merge nicht mehr per "Rebase and merge" mergen, auch nicht nach
  `git merge main`: dann `<name>-v2` frisch von `main`, Cherry-Pick, alten PR schliessen
  (2026-10-19 bei vier PRs nötig). Ein Kreuz auf `main` ist kein abgebrochener Lauf (eigene
  Concurrency-Gruppe je Commit): `gh run rerun <id>`, wenn auf `main` kein anderer Lauf läuft.

  **Warum Rebase-Merge:** Per Fast-Forward nach `main` gekommene Commits zählt GitHub großenteils
  nicht in Kasums Contributions, "Rebase and merge" schreibt sie neu, jeder zählt (01.10.2026
  nachgemessen). Nachträglich zählen lassen (Standard-Branch kurz wechseln, dabei nichts auf `main`
  pushen oder mergen): [Changelog, Anhang](docs/CHANGELOG-2026.md#anhang-aus-claudemd-ausgelagert-am-2026-10-06).
- **Dependabot-PRs** (wöchentlich) nie ohne Kasums Entscheidung mergen, es gibt
  bewusst keinen Auto-Merge. **Nie mergen:** der Vercel-Bot-Branch
  `vercel/install-vercel-web-analytics-…` (PR #1, Draft). Web Analytics ist ein anderes
  Produkt als Speed Insights und steht nicht in Datenschutz und `/cookies`.
- **Mutationstest für jede neue Schranke:** Schranke kaputt machen, der Test muss
  anschlagen, danach den Quelltext aus der Sicherung wiederherstellen (nicht
  `git checkout` auf Dateien mit eigenen ungesicherten Änderungen).
- **Rechtstexte** (Impressum, AGB, Datenschutz, Cookies, Nutzungsrichtlinie) nicht
  ungefragt ändern: Änderung vorschlagen, Kasum entscheidet, juristisch prüfen
  lassen. **Tarife, Secrets, Umgebungsvariablen, Vercel-Einstellungen und Migrationen
  auf Produktion** nur nach seinem ausdrücklichen Ja (lesend prüfen, ändern, lesend
  verifizieren).
- **Secrets nie mit `NEXT_PUBLIC_*`** prefixen, landen sonst im Client-Bundle.
  Server-Keys (`SUPABASE_SERVICE_ROLE_KEY`, `ZAI_API_KEY`, …) ohne Prefix.
- **Keine rohen Hex-Farben** in Komponenten, nur semantische Token-Utilities (siehe
  [DESIGN.md](docs/DESIGN.md)).
- **User-scoped Queries:** RLS scope + zusätzlich explizit `.eq("user_id", …)`
  (Defense-in-depth), v. a. wo Counts Limits durchsetzen. Für die Seiten unter `src/app/(app)/` hält es `owner-scoped-reads.test.ts` je Abfrage fest. **Nutzer auf App-Seiten:** `getSessionUser()` (`server/session.ts`), nie `auth.getUser()` (`app-pages-session.test.ts`).

**Wenn du etwas hinzufügst, gehört dazu** (jeweils ein Test erzwingt es):

| Neu | Dann auch |
|---|---|
| Cookie oder `localStorage`-Schlüssel | Eintrag in `features/marketing/lib/cookie-inventory.ts` (und `/cookies` stimmt dann) |
| Seite in der eingeloggten App | Eintrag in `APP_PREFIXES`, öffentliche Seite in `PUBLIC_PREFIXES`, beide Listen in `shared/lib/app-routes.ts` |
| Seite mit Captcha | Eintrag in `thirdPartiesFor()` (`shared/lib/third-party-paths.ts`; ein Seitenwechsel im Browser behält die Policy der ersten Seite, `FreshDocumentForThirdParties` im Root-Layout lädt dann neu) |
| Öffentliche Seite | Englischer Text (keine Sprachwahl, auch die Rechtstexte); Metadaten über `pageMetadata()`; keine `FadeIn` und kein `motion.h1` um eine `h1`; eine Komponente aus dem App-Wörterbuch in einem `I18nProvider` mit `messagesFor("en")` |
| Text eines Hilfe-Artikels oder Anleitungs-Kapitels geändert | `updated` in `docs-nav.ts` bzw. `guide-nav.ts` nachziehen; neue Szene: `docs/MASCOT.md`, "Szenen der Prompting-Anleitung" |
| UI-Text | Wörterbuch `shared/i18n/messages/`, alle fünf Sprachen (fr/it/es sind nie von Muttersprachlern geprüft: im PR kennzeichnen) |
| Migration | Policy und Grant mitliefern, vorher `revoke all` für `anon` und `authenticated`; jede an `authenticated` vergebene Funktion von `PUBLIC` entziehen (`migrations.test.ts`). Auf Produktion nur mit Kasums Ja; braucht der Code die Migration, erst sie, dann den Code |
| Aufruf eines Modell-Anbieters | durch `src/server/llm/` (und damit Retry und Failover), nie ein SDK direkt |
| Fehlermeldung zu einer Anfrage im Browser | `readProblem` und `failureText` aus `shared/lib/read-problem.ts`, nie `error.message` zeigen; Kopieren über `useCopyToClipboard` |
| Zeile einer langen Liste (Chats, Projekte) mit Link | `HoverPrefetchLink` aus `shared/ui`, kein bloßes `<Link>` (`list-prefetch.test.ts`) |
| Kommentar im Code, auch in Konfigurations- und Build-Dateien | **englisch** und knapp (seit 2026-12-22, ein deutscher Kommentar lässt `comment-history.test.ts` scheitern), sagt, was gilt und warum, **kein Verlauf** (der steht im Changelog, Ratsche im selben Test: Daten, Audit-Kennungen, "used to"); Pfade relativ zu `src/` (`comment-paths.test.ts`); beim Anfassen einer Datei angleichen, kein Großumbau (#139) |
| Server-Key eines Anbieters (`GEMINI_API_KEY`) | vorher Datenschutz Ziffer 4 und 5 um ihn ergänzen (seit 2026-10-17 nennt der Text Google nicht mehr) |
| Datei in `src/server/` | `import "server-only"` |
| Zod-Schema | `z` aus `@/shared/lib/zod`, nie aus `"zod"` (Meldungen wie zod 3). **Im Browser-Code `import * as z from "@/shared/lib/zod"`**, `import { z }` nur in `src/server/` und `src/app/api/` (sonst +65 KB auf `/login`, #134); beides hält `zod-import.test.ts` |
| Mail-Vorlage | `supabase/templates/`, Link über `/auth/callback`; im Dashboard neu einfügen |
| Node-Version ändern | alle Stellen, siehe [SETUP.md](docs/SETUP.md), "Node version" |

## Env-Dateien

| Datei | Wird gelesen von |
|---|---|
| `.env.local` | `npm run dev`, Dev-Docker (`docker-compose.yml`), Screenshot-Script |
| `.env` | Prod-Docker (`docker-compose.prod.yml`) |
| `.env.example` | Vorlage (committed) |

`.env*` (außer `.example`) sind gitignored. Schema in [.env.example](.env.example).

## Struktur (Kurzform)

Begründung der Struktur: [docs/audits/RESTRUCTURE-2026-08-02.md](docs/audits/RESTRUCTURE-2026-08-02.md).

```
src/app/       NUR Routing. (marketing) = öffentlich (inkl. (legal)),
               (app) = eingeloggt, (auth) = Login/Signup, api/ = Handler.
               auth/callback ist ein ECHTES Segment, nicht verschieben.
src/features/  Vertikale Schnitte, je components/ hooks/ lib/:
               auth · chat · marketing · projects · prompts · settings
src/shell/     App-Rahmen (Sidebar, Mobile-Nav, Command-Palette). Darf
               Features mounten — Features dürfen einander NICHT kennen.
src/server/    Nie im Browser, jede Datei mit `import "server-only"`.
               security/ (crypto, csp, rate-limit, turnstile, url-safety),
               brain/ (github.ts, analyze.ts — Projekt-Gedaechtnis),
               billing/, observability/, http/, supabase/, llm/ (je Anbieter eine Datei), llm-retry.ts,
               llm-failover.ts, model-call.ts (Kostenkette), env.ts, byok.ts, project.ts, system-prompt.ts
src/shared/    Von überall nutzbar, kennt niemanden über sich:
               ui/ brand/ motion/ providers/ lib/ supabase/
tests/guards/  Repo-weite Invarianten (Kontrast, server-only, Schichtgrenzen,
               Routenlisten, SEO-Metadaten, sichtbare Überschriften, Cookies,
               Node-Version, Mail-Vorlagen, Dependabot, Migrationen)
e2e/           Browser-Smoketests (Playwright, lokaler Supabase-Stack, Postfach)
cli/           Terminal-App, eigenes npm-Paket ohne Abhängigkeiten (node:test, Mutationen; ESLint und tsc lassen es aus)
skill/         Skill /pp (skill/pp), Installer, Tests, Messung; nicht mehr weiterentwickelt
supabase/migrations/  SQL, Schema, RLS, Grants, gehärtete Funktionen (0001→)
```

**Wohin gehört eine neue Datei?** Berührt sie ein Geheimnis → `src/server/`
(+ `server-only`). React-Hook → `…/hooks/` (+ `client-only`). Gehört sie zu
genau einem Feature → `src/features/<f>/`. Brauchen sie zwei Features →
`src/shared/`. Test immer als `<name>.test.ts(x)` **daneben**.

Braucht ein Modul sowohl ein Feature ALS AUCH `src/server/`, gehört es ins
Feature, nicht nach `server/`: die Richtung `features/ → server/` ist erlaubt,
die Gegenrichtung nicht. `brain-sources.ts` ist der Fall — es kennt die
Projektdateien und den GitHub-Import, deshalb liegt es in
`features/projects/lib/`, und `server/brain/analyze.ts` bekommt fertige Daten
übergeben statt selbst zu laden.

**Eine Ausnahme von "app/ nur Routing":** `src/app/api/chat/` trägt neben `route.ts` die
Schritte des Chat-Zugs (`gate.ts`, `allowance.ts`, `turn.ts`, `reply-stream.ts`). Sie
mounten das Chat-Feature, das Projekt-Feature (`buildProjectContext`) UND `server/`,
und das darf nur `app/`: ein Feature dürfte das Projekt-Feature nicht kennen. Die
Dateien importieren einander **relativ** (der Schicht-Guard verbietet `@/app/…`). Ein
Schritt gibt ENTWEDER eine `Response` (die Route antwortet damit sofort) ODER seinen
Wert zurück; die Reihenfolge der Schritte und die Rückgabe der Reservierungen an jedem
Ausstieg hält `route.exits.test.ts` fest. Was keine Reservierung und kein Feature braucht
(Verlauf kürzen, deutsche Fehlertexte), liegt in `features/chat/lib/turn-*.ts`.

**Der Chat im Browser** (`features/chat/`): `components/chat.tsx` setzt nur zusammen
(`chat-thread.tsx`, `chat-notices.tsx`, Composer, Sprachleiste). Der Zustandsautomat
eines Zugs steht in `hooks/use-chat-turn.ts`, die Anfrage samt Stromlesen in
`hooks/run-chat-turn.ts` (reine Teile: `lib/turn-state.ts`, `lib/turn-outcome.ts`), dazu `use-chat-scroll.ts`, `use-attach-notice.ts` und
`lib/chat-wire.ts`. `chat.turn.test.tsx` hält den Automaten fest, `chat.test.tsx` die
Oberfläche.

Die Schichtgrenzen erzwingt [tests/guards/layer-boundaries.test.ts](tests/guards/layer-boundaries.test.ts),
nicht ESLint: `no-restricted-imports` mit `patterns` läuft über minimatch, und
das ist hier durch den `brace-expansion`-Security-Override kaputt
("expand is not a function"). Den Override dafür zu lockern wäre der falsche
Tausch.

Sicherheits-Header sitzen in [next.config.ts](next.config.ts). Der DB-Layer
(RLS, Grants, `search_path`-Hardening) ist bewusst sorgfältig, beim Ändern den
Stil halten und neue Tabellen mit Policy + Grant versehen.

---

## Mascot-System, Finn

Finn ist das zentrale Markenmerkmal. Das vollständige Spec steht in [MASCOT.md](docs/MASCOT.md).

**14 States:** `idle | welcoming | curious | listening | thinking | researching |
building | organizing | explaining | delivering | celebrating | helping | waiting | sad`

**Schlüssel-Komponenten:**
- `src/shared/brand/mascot-states.ts`, State-Registry (Single Source of Truth)
- `src/shared/brand/mascot.tsx`, Base-Komponente mit `state?` prop
- `src/shared/brand/animated-mascot.tsx`, AnimatePresence-Crossfade + Idle-Loops
- `public/mascot/dolphin-<state>.png`, 14 Assets, eins pro State (zwei
  zusätzliche, unreferenzierte Originale sind seit B-7, Audit 06.09.2026, entfernt)

**Animations-Presets:** `float | lean | nod | think | bob | cheer | peek | sigh`, reines CSS (`.finn-idle-*` in `globals.css`,
Werte in `animated-mascot.test.tsx`, ebenso die `Floaters`): läuft im Compositor statt je Bild in JavaScript, unter reduced-motion still.

**State-Zuordnung (Landing Page):**
- Hero-Intro: `welcoming`
- Hero-Demo-Narration: `curious → listening → delivering` (Idee, Rückfrage, Prompt)
- HowItWorks: `building`
- ProductShowcase: `organizing` (float, rechts neben der Headline, ab lg; Brand-Audit #1, 2026-07-17)
- `/open-source`: `helping`
- FinalCTA: `celebrating`
- Footer: idle (Base-PNG via `<Mascot>`)

**App-State-Zuordnung:**
- Chat-Empty-State: `curious`
- Loader (`dolphin-loader.tsx`): `waiting`
- Success-Celebration: `celebrating`
- Toast success/error: `celebrating` / `sad`
- 404/Error-Pages: `sad`
- `global-error.tsx`: NICHT angefasst (raw `<img>`, Root-Boundary)

---

## Landing Page, aktueller Zustand

Die öffentliche Website stellt das Produkt auf zwei Seiten vor: die Landing Page
und `/open-source`. `/features` gibt es nicht mehr (`next.config.ts` leitet auf
`/#features` um). Daneben stehen die Hilfe (`/docs`), `/about`, `/contact`,
`/compare` mit vier Vergleichsseiten und die Rechtstexte. Die Vergleiche sind wie
die Hilfe geschrieben, nicht in Finns Ich-Form, und nur über Footer, Hilfe-Übersicht,
Sitemap und `llms.txt` erreichbar (die Aufgabenseiten unter `/tasks` über Hilfe-Übersicht, Sitemap und `llms.txt`), nicht über die Navbar. Die Landing Page stellt keine
Fragen; dass PromptPrinter nichts kostet und wie man es selbst betreibt, steht auf `/open-source`.

**Reihenfolge** (`src/app/(marketing)/page.tsx`):
```
Navbar → Hero → HowItWorks → ProductShowcase → FinalCTA → Footer
```

| Datei | Zustand | Finn |
|---|---|---|
| `hero.tsx` | Finn + Sprechblase links, Headline und CTAs rechts, darunter die HeroDemo in drei Stufen (Idee → Rückfrage → Prompt, spiegelt das echte CodeBlock-Chrome aus `chat-markdown.tsx`). „Take a look first" springt auf `#product`. Keine Key-Zeile unter den Knöpfen (Kasum 2026-10-20, `landing-key-hint.test.ts` hält es fest). | `welcoming` + Stage-States |
| `how-it-works.tsx` | Drei Schritte (Idee → kurz klären → startklar) in flachen `card-surface`-Karten. Trägt `id="features"`, das Sprungziel der Navbar. Darunter die Karte „Good to know": der AI-Key und im zweiten Absatz Open Source und Selbstbetrieb („No key at all", Links GitHub und `/docs/self-hosting`), bewusst kein vierter Schritt. | `building` |
| `product-showcase.tsx` | Interaktive Workspace-Vorschau (Chats / Projekte) mit demselben Pillen-Umschalter (`NavSwitcher`) wie die echte Sidebar. Einziges „Schau es dir an"-Element. | `organizing` |
| `final-cta.tsx` | Persönlicher Abschluss, „The idea is the hard part. We'll do the rest together.", darunter Gratis-Prompts, AI-Key und dass der Code offen auf GitHub liegt (kein Wort zu Zahlungsmitteln). | `celebrating` |
| `footer.tsx` | Links Finn, ein Satz in seiner Stimme und drei blaue Knöpfe nach draussen (GitHub, LinkedIn, Portfolio; `author-links.ts`), rechts die Seiten in drei Spalten mit Überschrift (Product, Help and contact, Legal), darunter Linie und Copyright. Grosszügig gesetzt (fette Spaltentitel, grosse Links, viel Luft; nebeneinander ab 1280 px; Kasum 2026-11-30, `footer.test.tsx`). Kein Agentur-Credit (Kasum 2026-11-20). | `idle` |
| `navbar.tsx` | Fest oben und beim Scrollen unverändert (keine Pille, keine Linie): helle, leicht durchscheinende Fläche mit Blur (`--header-surface`), darunter eine Wasserkante aus drei Lagen (`header-water.tsx`, unter reduced-motion still). Raster `1fr auto 1fr`: Logo, fünf Links mittig ohne Untermenü (`MARKETING_NAV`: Features, Open Source, Skill, CLI `/terminal`, MCP), Knöpfe. | kein Finn |

**`/open-source`:** Fliesstext in Finns Ich-Form, vier Abschnitte (Browser, selbst betreiben, Terminal mit
`--local`, Code und Lizenz), Finn `helping`; bewusst keine Karten, sie läsen sich wie Tarife.

**Entfernt, nicht wiederherstellen:** `Capabilities`, `Problem`, `ExampleOutput`,
`Integrations`, `FeaturesGrid`, `PricingBridge`, `PricingGrid`, `FAQ` und die Preisseite
`/pricing` samt Beruhigungs-Kartenreihe. Die Gründe stehen im Changelog.

---

## Brand-Prinzipien (aus laufenden Design-Entscheidungen)

- **Finn spricht in Ich-Form**, alle Marketing-Copy ist in Finn's Stimme, nicht Corporate-Voice.
- **Kein Jargon in Marketing-Texten**, PRD, Blueprint, Schema, Long-Context, Artefakt,
  RLS sind aus allen Landing-Page-Texten gestrichen. Nur im App-UI und FAQ (wo Nutzer
  es erwarten) erlaubt.
- **Keine SaaS-Template-Muster**, kein Feature-Grid, keine nummerierten Karten,
  keine Status-Pulse-Indikatoren. Ausnahme auf Kasums Wunsch: der Footer hat Spalten mit Überschrift.
- **Whitespace ist Absicht**, Litany-Prinzip: weniger Struktur = mehr emotionaler Impact.
- **Finn reist durch die Seite**, welcoming → building → delivering → helping → celebrating → idle.
  Er soll nicht als dekorativer Sticker wirken, sondern als Begleiter.
- **Footer = Finn's Abschluss**, die Seite beginnt mit Finn, sie endet mit Finn.

---

## Nicht anfassen (stabil), und was bewusst offen ist

- Mascot-State-System und alle 14 Assets.
- Hero-Demo (drei Stufen), Finn im Footer.
- Auth-Flow, DB-Migrationen, RLS-Policies: nur mit Test und Grund. Der Auth-Flow
  wurde am 2026-10-06 angefasst (Reset-Link, siehe Changelog), mit Tests und einem
  Browser-Test, der ihn Ende zu Ende prüft.
- **Offen im Design:** die Frage „Dark Mode wirkt kalt" (Palette-Verbindung
  Creme/Coral/Navy, `--accent-warm` wartet auf echte Höhepunkte). Heikles
  „felt, not seen"-Terrain, Roadmap in [DESIGN.md](docs/DESIGN.md), „Finn's World".
  Die rund 13 verstreuten `focus:ring`-Stellen blieben auf dem flachen Ring.
