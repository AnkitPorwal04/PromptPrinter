# CLAUDE.md, Projekt-Kontext für Claude-Code-Sessions

Wird bei jedem Session-Start geladen. Kurz: was das Projekt ist, in welchem Zustand es steckt, nach welchen Regeln hier gearbeitet wird.

## Was ist die CLI (`cli/`)?

Das Programm zu PromptPrinter fürs Terminal, in zwei Arten:

- **Ohne Konto (`--local`):** das Programm spricht selbst mit einem Modell über die Chat-Schnittstelle von OpenAI (`/chat/completions`), Standard Ollama auf `http://localhost:11434/v1`, sonst jeder Server mit `--base-url` (LM Studio, OpenRouter, ...). Finns Regeln stehen in `src/finn-prompt.mjs`. Kein Server von PromptPrinter, keine Sitzung. Seit 2026-11-17, der Teil, mit dem PromptPrinter als offenes Projekt mit freien Modellen läuft.
- **Mit Konto:** dünner Client auf dem Chat der Web-App im selben Repo (`BajKasum/PromptPrinter`, Wurzelordner). Anmeldung per Geräte-Code im Browser, danach eine eigene Supabase-Sitzung als `Authorization: Bearer`.

Das Programm liegt im Ordner `cli/` des Haupt-Repos, ein eigenes Repo gibt es nicht mehr. Plan und Stand stehen im Vault: "PromptPrinter Terminal-App Stand und Restplan", "PromptPrinter Terminal-App Architektur".

## IST-Zustand

Gegenwart, keine Historie.

- **Phase 2 gebaut:** Startbild, `login`, `logout`, `whoami`, Chat, `/pp <Idee>`, `/new`, `/copy`, `/save`.
- **`/an claude`, `/an codex` gebaut:** startet den Agenten im selben Terminal, der Prompt ist ein eigenes Argument nach `--`. Nie über eine Shell; unter Windows wird die `.cmd`-Datei von npm zu ihrem Skript aufgelöst, eine unbekannte Form wird nicht gestartet.
- **MCP gebaut:** `promptprinter mcp` (stdio, MCP 2026-07-28 und die älteren Versionen mit `initialize`), Werkzeuge `create_prompt`, `list_saved_prompts`, `get_saved_prompt`. Nutzt die gespeicherte Anmeldung, meldet nie selbst an. Die Liste kommt von `GET /api/cli/prompts` und `/api/cli/prompts/[id]` der Web-App; der Verlauf einer Rückfrage liegt im Speicher des Prozesses, unter der `conversation_id`.
- **Phase 3 gebaut:** `/pp --kontext <Idee>`. `src/context.mjs` ist eine Kopie von `skill/pp/scripts/context.mjs` (Herkunft im Kopf, Pin `contract/context-pin.json`; `test/context.test.mjs` und `npm run contract` melden Abweichungen), `src/project-context.mjs` baut daraus die Nachricht: höchstens 8000 Zeichen, gekürzt wird nur der Kontext. Vorschau mit Empfänger und Hinweis auf den Chat-Verlauf, nur ein getipptes `j` sendet, aus einer Pipe nie. Z.ai nennt die Vorschau nur, wenn die Adresse die voreingestellte ist und `api/cli/me` `serverModel: "zai"` meldet (der Server tut das nur ohne Ausweich-Anbieter), sonst den Server samt Adresse neutral (`recipientMessage` in `src/account.mjs`).
- **Ohne Konto gebaut:** `--local [--model] [--base-url]`, Key nur über `PROMPTPRINTER_API_KEY`. Chat, `/pp`, `/pp --kontext` (Empfänger ist der Endpunkt, nichts gespeichert), `/copy`, `/save`, `/an`. `/whoami`, `/login`, `/logout` sagen, dass es kein Konto gibt; `mcp` braucht weiter ein Konto. Ein Modell ohne `--model` nur, wenn der Endpunkt genau eines anbietet. Geprüft gegen einen Stub (`test/support/model-stub.mjs`), nie gegen ein echtes Ollama.
- **Auf npm:** `promptprinter`, ab 0.2.1 (die erste Fassung von Hand mit Kasums Konto, ohne Provenance), ab 0.2.2 über den Release-Workflow mit Provenance. Im GitHub-Release `v2.0.1` der Web-App liegt zusätzlich `promptprinter-0.2.0.tgz`.
- **Im MCP-Register** als `io.github.BajKasum/promptprinter`, Version 0.2.2 (`server.json`, `mcpName` in `package.json`).

## Aufbau

Node 22 oder neuer, ESM, **keine Laufzeit-Abhängigkeiten**.

| Datei | Aufgabe |
|---|---|
| `bin/promptprinter.mjs` | Einstieg, Versionsprüfung |
| `src/args.mjs` | Befehlszeile lesen: Hilfe und Version zuerst, dann Befehl und Optionen, vor Adresse, Sitzung und Netz |
| `src/cli.mjs` | Befehle von aussen, Start des Programms |
| `src/repl.mjs` | Eingabezeile und Befehle im Programm |
| `src/api.mjs` | je Route eine Methode, keine Umleitungen |
| `src/session.mjs` | Sitzung auf der Platte, Sperre, Erneuern |
| `src/login.mjs` | Anmeldung per Geräte-Code |
| `src/chat.mjs` | ein Zug, Verlauf |
| `src/local.mjs` | ohne Konto: Einstellungen, Endpunkt, Strom, `<think>`-Filter, ein Zug, Fehlertexte |
| `src/finn-prompt.mjs` | Finns Regeln, Kopie aus dem Haupt-Repo, nie von Hand ändern |
| `src/sse.mjs` | Antwort-Strom lesen |
| `src/render.mjs` | Antwort zeichnen, Blöcke rahmen |
| `src/text.mjs` | Steuerzeichen entfernen, umbrechen |
| `src/system.mjs` | Zwischenablage, Datei, Browser |
| `src/mcp.mjs` | `promptprinter mcp`: MCP-Server über stdio, Werkzeuge |
| `src/agents.mjs` | `/an claude`, `/an codex`: Agent finden und ohne Shell starten |
| `src/messages.mjs` | Texte, deutsch und englisch |

## Regeln, die hier gelten

- **Text vom Server ist fremd.** Was auf den Bildschirm geht, läuft durch `sanitize` (`text.mjs`): ein Terminal führt Steuerfolgen aus.
- **Ein Token geht nur an seinen Server.** `session.mjs` lädt eine Sitzung nur für den Server, der sie ausgestellt hat; `api.mjs` folgt keiner Umleitung; `config.mjs` erlaubt `http` nur auf dem eigenen Rechner.
- **Mit Konto kennt das Programm den Key des Anbieters nie.** Der Server holt ihn pro Zug.
- **Ohne Konto geht ein Key nur an seinen Endpunkt:** nur aus `PROMPTPRINTER_API_KEY` (nie als Argument), nur als `Authorization`, wenn es einen gibt, keine Umleitung, `https` ausser auf dem eigenen Rechner, keine Zugangsdaten in `--base-url`. Was das Modell schickt, ist fremd wie Text vom Server: durch `sanitize`.
- **Kein Token, kein Geräte-Code in einer Ausgabe.**
- **Das neue Refresh-Token wird gespeichert, bevor es jemand benutzt.** Auf Produktion erkennt der Auth-Server wiederverwendete Tokens.
- **Kein Programm nur mit seinem Namen starten.** Node sucht es unter Windows zuerst im Arbeitsordner, und das Programm läuft oft in einem fremden Projekt: git über `findGit` (`context.mjs`, nur absolute PATH-Ordner), PowerShell, rundll32, `whoami` und `icacls` mit festem Pfad aus System32, `/an` über `findOnPath`.

## Verhältnis zur Web-App

Ein Repo, getrennte Pakete: das Programm importiert nie Code der Web-App, denn es geht allein auf npm. MIT wie der Rest des Repos. Übernommen sind Verträge und Ideen als eigener Text, dazu eine wörtliche Kopie: Finns Regeln (`src/finn-prompt.mjs` aus `CHAT_SYSTEM_PROMPT` in `src/server/system-prompt.ts`).

| Quelle in der Web-App | Wird hier |
|---|---|
| `src/shared/lib/chat-stream.ts` | `src/sse.mjs` |
| `src/app/api/cli/*/route.ts` | `src/api.mjs`, `src/login.mjs`, `src/mcp.mjs` (gespeicherte Prompts) |
| `src/shared/lib/chat-limits.ts` | `src/chat.mjs` |
| `extractPrompt` in `src/shared/lib/saved-prompts.ts` | `src/extract-prompt.mjs` |
| `normalizeFences` | `src/render.mjs` |
| `src/shared/lib/ai-marker.ts` | `src/system.mjs` |
| `CHAT_SYSTEM_PROMPT` in `src/server/system-prompt.ts` | `src/finn-prompt.mjs` (wörtlich; bei Änderung neu kopieren, Kopf behalten) |

`npm run contract` vergleicht die Dateien der Liste `contract/pins.json` mit dem Stand im selben Checkout. Dasselbe prüft jeder `npm run test` im Wurzelordner, dazu Finns Regeln Zeichen für Zeichen gegen den Server und dass jede Fehlerart, die das Programm unterscheidet (`err.kind` in `src/`), von einer Route gesendet wird, mit der es spricht (`tests/guards/cli-contract.test.ts`). Wird er rot, hat sich der Vertrag oder ein Kommentar dort geändert: lesen, hier nachziehen, dann `node cli/scripts/check-contract.mjs --update`, im selben Pull Request.

## Arbeitsregeln (die `CLAUDE.md` des Haupt-Repos gilt)

- Git-Staging explizit per Dateiname. Nach `main` per Pull Request mit "Rebase and merge", Branches nie löschen, nie force-pushen.
- Vor jedem Push: in `cli/` `npm run check && npm test`, dazu das Gate des Haupt-Repos. Die CI dafür ist `.github/workflows/cli.yml`. Für jede neue Schranke eine Zeile in `test/mutation.mjs` (`npm run mutation`).
- Commit-Nachrichten deutsch, Conventional Commits, Trailer `Co-Authored-By: Claude <aktuelles Modell> <noreply@anthropic.com>`.
- Kommentare auf Deutsch, sagen was gilt und warum, kein Verlauf.
- Veröffentlichung auf npm, Rechtstexte: nur mit Kasums ausdrücklichem Ja.

## Veröffentlichung

Eine neue Fassung ist Kasums Entscheid. In `package.json` steht kein `"private"`, ein `npm publish` mit seinem Konto ginge also durch: deshalb hier nie `npm publish`, `npm stage publish`, `npm login`, `mcp-publisher publish` oder einen Tag `cli-v*` setzen.

- **Paketinhalt:** `"files"` lässt nur `bin`, `src`, `LICENSE`, `README.md` und `package.json` hinein, `test/package.test.mjs` fragt dazu `npm pack --dry-run`. npm lässt eine `.env` in diesen Ordnern nicht von sich aus weg, der Test schlägt dann an. Die README steht auch auf npmjs.com, ihre Links und Bilder sind deshalb vollständige Adressen.
- **Weg:** `.github/workflows/cli-release.yml` im Haupt-Repo läuft nur auf einen Tag `cli-vX.Y.Z` (Tag gleich Version aus `cli/package.json`, Commit auf `main`), meldet sich per Trusted Publishing an und legt die Fassung mit Provenance gestuft ab (`npm stage publish`, braucht npm ab 11.15.0). Installierbar ist sie erst, wenn Kasum sie auf npmjs.com mit dem zweiten Faktor freigibt. Kein npm-Token im Repo, `test/release-workflow.test.mjs` hält das fest.
- **Auf npmjs.com** ist beim Paket der Trusted Publisher eingetragen (GitHub Actions, `BajKasum/PromptPrinter`, Workflow `cli-release.yml`, Umgebung `npm`, erlaubte Aktion nur "npm stage publish"). Ein neu eingetragener verfällt, wenn ihn 2 Tage lang kein Lauf nutzt. Unter "Publishing access" Tokens sperren.
- **Neue Fassung:** per PR die Version in `cli/package.json`, beide Versionen in `cli/server.json` und den Status in der README erhöhen, nach dem Merge setzt Kasum den Tag `cli-vX.Y.Z` auf `main`, pusht ihn und gibt die abgelegte Fassung auf npmjs.com frei.
- **MCP-Register** (`registry.modelcontextprotocol.io`, laut eigener Doku noch eine Vorschau): `server.json` ist der Eintrag, `mcpName` weist ihm das npm-Paket zu, `test/server-json.test.mjs` hält Name, Version und Befehl passend. Erst wenn die Fassung auf npm installierbar ist: Kasum holt `mcp-publisher` aus den Releases von `modelcontextprotocol/registry`, führt in diesem Ordner `mcp-publisher validate`, `mcp-publisher login github` und `mcp-publisher publish` aus. Ein veröffentlichter Eintrag lässt sich je Version nicht ändern, und mit dem Veröffentlichen gelten die Bedingungen des Registers: die Angaben darin sind danach gemeinfrei (CC0 1.0).
- **README:** steht auf npmjs.com und wird mit jeder Fassung neu übernommen.
- **Windows:** `session.mjs` gibt dem Sitzungsordner eine eigene Zugriffsliste (keine geerbten Rechte, nur der Nutzer), wie `0700` anderswo. `whoami` und `icacls` mit festem Pfad aus System32, in Git Bash steht ein anderes `whoami` vorn. Die Mutationen dazu laufen nur unter Windows, in der CI im Job "Mutationen unter Windows".
- **Abnahme mit dem echten Programm:** `acceptance/`, ausserhalb von `npm test` und Paket, läuft mit der Web-App im Wurzelordner gegen den lokalen Stack (`acceptance/README.md`).
