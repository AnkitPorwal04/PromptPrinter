# Testbericht, 2026-12-22

**Gegenstand:** PromptPrinter (Web-App, API, Terminal-App in `cli/`), Branch `test/systematic-tests`
**Grundlage:** Modul 450 (Testkonzept, Teststufen, White-Box, Black-Box, Mutation, Fuzzing, Testprotokoll)
**Ergebnis:** 14 Mängel im Produkt gefunden und behoben, davon 0 critical, 3 major, 11 minor. Ein kleiner Mangel liegt in
Next.js und bleibt offen. Alle Tests grün.

> Dieser Bericht nennt auch, was **nicht** geprüft wurde (Abschnitt 7). Zahlen sind gemessen, Urteile als solche gekennzeichnet.

## 1. Testkonzept

- **Ziel:** Fehler finden, die die 392 vorhandenen Testdateien nicht sehen, und Korrekturen mit einem Test festhalten.
- **Vorgehen:** zuerst Grenzwerte und Äquivalenzklassen an den Eingaben, dann die Zustände und Entscheidungen des Servers, dann
  das laufende System im Browser, zuletzt Mutationstests als Prüfung der Tests selbst.
- **Umgebung:** Windows 11, Node 24, Chromium ohne Fenster, lokaler Produktions-Build. Keine Tests gegen Produktion mit
  Schreibzugriff, kein echter KI-Anbieter.
- **Ende:** volles Gate grün, Mängel behoben oder benannt, Überlebende der Mutationstests einzeln beurteilt.

| Klasse | Bedeutung |
|---|---|
| critical | Absturz, Datenverlust für viele oder Sicherheitslücke im normalen Gebrauch |
| major | Eine Funktion scheitert, Daten eines Kontos gehen verloren, oder ein Inhalt ist für eine Gruppe nicht erreichbar |
| minor | Störend oder unsauber, die Funktion bleibt nutzbar |

## 2. Teststufen und Verfahren

| Stufe | Was | Verfahren |
|---|---|---|
| Unit | reine Funktionen in `shared/lib`, `features/*/lib`, `server/` | Äquivalenzklassen, Grenzwerte, Eigenschaftstests, Zweigabdeckung (C1) |
| Integration | API-Routen, Speicherwege, Kostenkette vor jedem Modellaufruf | Entscheidungstabellen, Zustandstabellen, Fehlerwege der Datenbank |
| System | gebaute App im Browser und über HTTP | E2E, Fuzzing, Monkey-Test, Lasttest, Link- und Seitenprüfung |
| Usability | Tastatur, Kontrast, schmale Bildschirme, Überschriften | axe (WCAG 2.2 A und AA) und Tastaturtests, ohne Testpersonen |
| Test der Tests | 22 Module | Mutationstests |

## 3. Testfälle

"Fälle" zählt alle Fälle der Datei, auch die, die es vorher schon gab. **Neu** heisst: Die Datei kam in dieser Runde dazu.

| ID | Prüfgegenstand | Verfahren | Datei | Fälle | Resultat |
|---|---|---|---|---|---|
| U-01 | Texte an ihren Schnittgrenzen, Emojis, Marker, YAML-Namen | Grenzwerte, Eigenschaften | `tests/systematic/text-boundaries.test.ts` (neu) | 37 | bestanden |
| U-02 | Text, den die Datenbank annimmt | Äquivalenzklassen | `shared/lib/storable-text.test.ts` (neu) | 17 | bestanden |
| U-03 | Dateiarten der Anhänge | Äquivalenzklassen | `shared/lib/file-kinds.test.ts` (neu) | 19 | bestanden |
| U-04 | Passwortregeln | Grenzwerte | `shared/lib/password.test.ts` | 54 | bestanden |
| U-05 | Platzhalter im Prompt | Grenzwerte | `shared/lib/placeholders.test.ts` | 34 | bestanden |
| U-06 | Monatsenden und Schaltjahre | Grenzwerte | `shared/lib/english-date.test.ts` | 17 | bestanden |
| U-07 | Export für Entwickler | Äquivalenzklassen | `shared/lib/prompt-export.test.ts` | 31 | bestanden |
| U-08 | Bild-Metadaten, auch beschädigt | White-Box, Zweige 125 → 137 von 137 | `features/chat/lib/image-metadata.test.ts` | 27 | bestanden |
| U-09 | Adressprüfung für eigene Endpunkte | Äquivalenzklassen, Mutation | `server/security/url-safety.test.ts` | 85 | bestanden |
| I-01 | Wer ein Modell aufrufen darf, was reserviert wird | Entscheidungstabelle | `server/model-call.test.ts` (neu) | 30 | bestanden |
| I-02 | Anmeldung der Terminal-App | Zustandstabelle | `server/cli-login/store.test.ts` (neu) | 24 | bestanden |
| I-03 | Chat speichern, auch wenn die Datenbank ablehnt | White-Box, Zweige 35 → 43 von 45 | `features/chat/lib/chat-persistence.test.ts` (neu) | 24 | bestanden |
| I-04 | Anhänge speichern, Fehlerwege | White-Box, Zweige 38 → 47 von 48 | `features/chat/lib/attachment-store.test.ts` | 68 | bestanden |
| I-05 | Sprachwechsel behält die übrigen Einstellungen | Fehlerweg | `shared/i18n/use-change-locale.test.tsx` (neu) | 9 | bestanden |
| I-06 | Sprachwahl mit der Tastatur | Zustände, Grenzwerte der Liste | `features/settings/components/language-preference.test.tsx` (neu) | 16 | bestanden |
| I-07 | Handy-Menü mit der Tastatur | Zustände | `features/marketing/components/navbar.keyboard.test.tsx` (neu) | 4 | bestanden |
| I-08 | Tagesbudget und Ausweichanbieter | Grenzwerte | `server/security/rate-limit.budget.test.ts` | 21 | bestanden |
| I-09 | Wiederherstellungs-Codes, Datenbankfehler | Fehlerweg | `server/security/recovery-codes.test.ts` | 18 | bestanden |
| I-10 | Verbindung mit Server-Rechten | Äquivalenzklassen | `server/supabase/admin.test.ts` (neu) | 5 | bestanden |
| S-01 | Barrierefreiheit, eine Seite jeder Art bei 320 und 1280 px | axe, Tastatur | `e2e/accessibility.spec.ts` (neu) | 14 | bestanden (a) |
| S-02 | App-Seiten auf 13 Adressen, 320 und 1280 px, hell und dunkel | axe | von Hand gestartet | 13 | 0 Verstösse nach den Korrekturen |
| S-03 | Seiten und Links | Systemtest | von Hand gestartet | 110 Aufrufe, 56 Seiten, 172 Links | alle Links in Ordnung |
| S-04 | API mit kaputten Anfragen, ohne Anmeldung | Fuzzing | von Hand gestartet | 3069 | kein Absturz (b) |
| S-05 | Zufällige Bedienung auf 12 Seiten | Monkey-Test | von Hand gestartet | 2185 Aktionen | 0 Fehler |
| S-06 | 40 gleichzeitige Anfragen, lokal | Lasttest | von Hand gestartet | 7500 | 0 Fehler, p95 125 bis 385 ms |
| S-07 | Elf E2E-Dateien der App gegen einen Stellvertreter für die Datenbank | E2E | `e2e/` | 11 Dateien | 2 Tests rot, erklärt (c) |
| T-01 | Terminal-App | Unit und Integration | `cli/`, `npm test` | 190 | 187 bestanden, 3 übersprungen |

(a) 13 Tests liefen zusammen gegen den Produktions-Build. Der 14. (Fokusring am Passwort-Knopf) kam zuletzt dazu und lief mit den
beiden anderen Tastaturtests gegen den Entwicklungsserver; ohne den Ring schlägt er fehl.
(b) `/api/cli/device` antwortete mit 503, weil lokal keine Datenbank lief.
(c) Der Stellvertreter kennt keine Datenbankregeln. Rot waren je ein Test in `about-me` und `account`, die genau solche Regeln
prüfen. Gegen echtes Postgres laufen alle E2E-Tests in der CI.

## 4. Mängel

Die Klasse ist ein Urteil nach der Tabelle in Abschnitt 1.

| ID | Klasse | Mangel | Behoben in |
|---|---|---|---|
| M-01 | major | Ein Emoji genau an der Schnittstelle des Titels (57 Zeichen im Chat, 71 beim Prompt) oder ein Nullzeichen im Text: Die Datenbank lehnte die ganze Zeile ab, die erste Nachricht oder das Speichern scheiterte | `shared/lib/storable-text.ts` |
| M-02 | major | Sprachwechsel bei einem Lesefehler überschrieb alle anderen Einstellungen des Kontos | `use-change-locale.ts` |
| M-03 | major | Tastatur auf den öffentlichen Seiten (#591): Escape schloss das Handy-Menü nicht, Tab verliess es, seitwärts scrollende Befehle waren nicht in jedem Browser erreichbar, der Knopf "Show password" zeigte keinen Fokus | `use-menu-keyboard.ts`, `scroll-region.tsx`, `password-input.tsx` |
| M-04 | minor | Die Prüfung eines Prompts wuchs quadratisch mit der Länge, bis 2,8 s bei 40'000 Zeichen | `prompt-check.ts` |
| M-05 | minor | Variablennamen wie `true` standen ohne Anführungszeichen im Kopf der `.prompt.md` | `prompt-export.ts` |
| M-06 | minor | Eine Schreibweise der Markierung um Projektdaten wurde nicht erkannt | `project-brain.ts` |
| M-07 | minor | Die 404-Seite stand bei 320 px seitlich über | `not-found.tsx` |
| M-08 | minor | Hinweise in der Anleitung waren ein Seitenbereich innerhalb des Hauptbereichs | `guide-blocks.tsx` |
| M-09 | minor | Der gesprochene Name des Konto-Knopfs enthielt den sichtbaren nicht (WCAG 2.5.3) | `account-menu.tsx` |
| M-10 | minor | Kontrast des Löschknopfs: 3,49:1 dunkel, 4,36:1 hell unter der Maus, verlangt sind 4,5:1 | `globals.css`, neuer Guard in `text-contrast.test.ts` |
| M-11 | minor | Das Auge im Key-Feld war nur 14 px breit | `api-key-field.tsx` |
| M-12 | minor | Projekt-Chats hatten keine Hauptüberschrift | `projects/[id]/chats/` |
| M-13 | minor | `/projects` und `/prompts` übersprangen eine Überschriftenebene | `library-card.tsx`, `saved-prompt-list.tsx` |
| M-14 | minor | Unbekannter Vergleich oder zurückgezogener geteilter Prompt: zwei Hauptbereiche auf der 404-Seite | `(marketing)/not-found.tsx` |
| O-01 | minor, **offen** | Adressen mit kaputter Kodierung (etwa `/shared/%ff`) geben 500 statt 400. Die Antwort kommt aus Next.js, bevor eigener Code läuft | nicht in diesem Repository |

**Mängel in den Tests selbst, ebenfalls behoben:** Eine Mutation der Terminal-App suchte einen übersetzten Kommentar und lief auf
`main` rot (#589). Die Kontext-Tests der Terminal-App hingen davon ab, wie beschäftigt der Rechner ist (#589). `mobile.spec.ts`
bestand nur, solange das Menü noch hereinfuhr. Ein Fall zu beschädigten Bildern erreichte seine Zeile nie.

## 5. Mutationstests

Jede Mutation ändert eine Stelle im Quelltext, mindestens ein Test muss dann scheitern. **1133 von 1232 erkannt (92 %)** in 22 Modulen.

| Modul | erkannt | Modul | erkannt |
|---|---|---|---|
| `normalize-fences` | 27/28 | `chat-attachments` | 30/34 |
| `turn-state` | 39/39 | `english-date` | 51/61 |
| `turn-transcript` | 60/64 | `file-kinds` | 15/15 |
| `cli-login/store` | 34/35 | `password` | 43/43 |
| `capped-stream` | 8/8 | `placeholders` | 77/78 |
| `request-body` | 12/23 | `plans` | 23/26 |
| `llm/finish` | 17/17 | `project-brain` | 66/79 |
| `model-call` | 99/100 | `prompt-export` | 98/100 |
| `daily-budget` | 30/31 | `prompt-versions` | 2/3 |
| `reserve-counter` | 8/9 | `saved-prompts` | 59/62 |
| `url-safety` | 148/163 | `word-diff` | 187/214 |

Dazu kommt `storable-text` mit 4 von 6 aus einer früheren Messung, in der Summe nicht enthalten.

**Urteil über die Überlebenden** (am Code gelesen, nicht bewiesen):

- **Gleichwertig, kein Test möglich oder nötig:** `word-diff` (Abkürzungen, deren Ergebnis der Algorithmus auch ohne sie findet),
  `url-safety` (Prüfungen hinter einer Prüfung, die dasselbe schon ausschliesst), `english-date` (Tag über 31 und Monatslänge decken
  sich gegenseitig), `placeholders`, `storable-text`, Teile von `chat-attachments` und `saved-prompts`.
- **Festgelegte Zahlen ohne eigenen Test:** Längen und Frist in `project-brain`, Obergrenzen in `request-body`, Zeilengrenze in
  `word-diff`, Seitengrösse in `prompt-versions`, Zahlen aus dem Entscheid in `plans`. Ein Test würde nur die Zahl wiederholen.
- **Anderswo abgedeckt:** `prompt-export` (YAML-Namen) durch U-01, das in der Messung nicht mitlief.
- **Kommt nicht vor:** `model-call` unterscheidet ein Limit von 0 und 1, ein Limit von 1 gibt es in keinem Plan.

In `turn-transcript` kam nach der Messung noch ein Test dazu, der Wert ist nicht nachgemessen.

## 6. Abdeckung und Gate

| | vorher (`main`) | nachher |
|---|---|---|
| Testdateien | 392 | 402 |
| Tests bestanden | 5499 | 5754 (2 übersprungen, 0 rot) |
| Anweisungen | 91,3 % | 92,4 % |
| Zweige | 88,72 % | 90,23 % |

Audit, Typecheck, Lint, Tests und Build sind grün.

## 7. Nicht geprüft

- **Keine Testpersonen.** Der Usability-Teil prüft Tastatur, Kontrast und Aufbau. Ob Menschen die App verstehen, sagt er nicht.
- **Kein echter KI-Anbieter.** Wie gut Finns Antworten sind, war nicht Gegenstand.
- **Nur Chromium.** Kein Safari, kein Firefox, kein echtes Handy, kein Bildschirmleser.
- **Datenbankregeln lokal nicht.** Trigger, Rechte und RLS prüft nur der E2E-Lauf der CI gegen echtes Postgres.
- **Last nur lokal,** auf einem Rechner. Über Vercel, Supabase und Upstash unter Last sagt der Lasttest nichts. Der Lasttest und
  das Fuzzing sind kein Angriffstest.
- **Terminal-App:** Von den 125 Mutationen ihrer Liste lief lokal nur die reparierte. Die ganze Liste fährt die CI.
- **Offene Zeilen im Chat:** `use-chat-turn.ts` (117, 120, 152, 179, 181, 185, 198, 200, 201) und `run-chat-turn.ts` (87, 109, 197,
  198, 203), zum grossen Teil Schutzabfragen hinter Knöpfen, die die Oberfläche in diesem Zustand nicht anbietet.
- **Vom Seitenlauf gemeldet, nicht einzeln nachgeprüft:** 14 Fokus-Meldungen (vermutlich Messfehler während einer Animation) und
  zwei kleine Klickziele.
- **Zwei Korrekturen ohne bleibenden Test:** M-08 und M-13. Der Handlauf mit den strengeren axe-Regeln fand sie, die Regeln im
  E2E-Test (WCAG A und AA) decken sie nicht ab.
- Weitere bekannte Lücken der Browser-Tests: [SETUP.md](../SETUP.md), "What is deliberately NOT checked".
