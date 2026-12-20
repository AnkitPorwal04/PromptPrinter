import { NextResponse } from "next/server";
import { z } from "@/shared/lib/zod";
import { createClient } from "@/server/supabase/server";
import { createAdminClient } from "@/server/supabase/admin";
import { reserveModelCall, type ModelCallAllowance } from "@/server/model-call";
import { rateLimit, rateLimitKey } from "@/server/security/rate-limit";
import { problem } from "@/server/http/api-problem";
import { readBody } from "@/server/http/validated-body";
import { captureError, logEvent } from "@/shared/lib/observability";
import { denied } from "@/server/security/security-log";
import { analyzeProjectBrain } from "@/server/brain/analyze";
import { reportAnalysisFailure } from "@/server/brain/analysis-failure";
import { parseGithubRepoUrl } from "@/server/brain/github";
import { collectBrainSources } from "@/features/projects/lib/brain-sources";
import type { ProjectBrainFacts } from "@/shared/lib/project-brain";
import { projectKind } from "@/shared/lib/project-kind";
import { isUuid } from "@/shared/lib/uuid";
import { requestT } from "@/server/i18n";
import type { Messages } from "@/shared/i18n/messages/de";
import { LOCALE_ENGLISH_NAMES } from "@/shared/i18n/locales";
import { rememberRepoHead } from "@/server/brain/repo-status";
import { secondFactorRefusal } from "@/server/supabase/second-factor-refusal";

/** Das Modell hat geliefert, nur das Speichern scheiterte: die Kosten sind entstanden. */
class BrainSaveError extends Error {}

export const runtime = "nodejs";
// Wie /api/chat: eine Analyse liest bis zu 14 Repo-Dateien plus die
// Projektdateien und macht danach einen Modellaufruf. Im Normalfall sind das
// wenige Sekunden (live gemessen: rund 4,5 s für den Modellteil), aber ein
// grosses Repo plus Screenshots kann deutlich darüber liegen, und ein Timeout
// mitten drin hinterlässt einen „analyzing"-Status, den erst der
// Zeitablauf-Fallback in project-brain.ts wieder auflöst.
export const maxDuration = 300;

// Die Analyse des Projekt-Gedächtnisses.
//
// ─── Warum die Analyse synchron in der Route läuft ─────────────────────────
// Die App hat kein Job-System (kein Cron auf Vercel, keine Queue), und eines
// nur hierfür einzuführen wäre ein grösserer Eingriff als das Feature selbst.
// Die Analyse ist ein einzelner Modellaufruf und dauert typischerweise
// Sekunden — das ist eine Wartezeit, die eine UI mit Spinner ehrlich abbilden
// kann. Der Preis dafür: reisst der Request ab, bleibt der Status auf
// „analyzing" stehen, denn der Prozess, der ihn aufräumen müsste, ist genau
// der, der weg ist. Statt dafür einen Cron zu bauen, entscheidet die
// Leseseite über den Zeitablauf (isAnalysisRunning), und „Neu analysieren"
// ist immer erlaubt.
//
// ─── Warum die Schreibzugriffe über den Service-Role-Client laufen ─────────
// project_brains hat bewusst nur ein select-Grant (migration 0037): der
// einzige Wert dieser Tabelle ist, dass die Fakten aus echten Quellen
// stammen, und ein insert/update-Grant für `authenticated` würde bedeuten,
// dass sich jeder sein „analysiertes" Ergebnis aus der Browser-Konsole
// schreiben kann. Der Preis ist, dass RLS hier nicht mehr greift — deshalb
// prüft die Route die Eigentümerschaft selbst, bevor sie irgendetwas
// schreibt, und jeder Schreibzugriff filtert zusätzlich auf user_id.

const brainRequestSchema = z.object({
  // null = ein hinterlegtes Repo wieder entfernen; weggelassen = das bereits
  // gespeicherte behalten.
  repoUrl: z.string().trim().max(300).nullish(),
});

type Params = { params: Promise<{ id: string }> };

// Eine Analyse ist ein Modellaufruf wie ein Chat-Zug und läuft durch dieselbe
// Kette (server/model-call.ts): mit eigenem Key auf dem Konto des Nutzers, ohne
// ihn nur für Admins auf dem Server-Key. Den Gratis-Rahmen bietet sie nicht an:
// er zählt fertige Prompts, und eine Analyse ist keiner.
//
// Der Aufruf ist beim Input teurer als ein Chat-Zug (bis zu 60 000 Zeichen
// Quellen), beim Output deutlich billiger (rund 250 Token statt bis zu 6144).
// Live gemessen liegt eine Textanalyse bei rund 0,0005 $ — in derselben
// Grössenordnung wie ein Chat-Zug, also zählt sie wie einer gegen das
// Tagesbudget des Server-Keys.

export async function POST(req: Request, { params }: Params) {
  // Die Sprache der Fehlermeldungen: die der App (Cookie pp-locale).
  const m = requestT(req).t.api;
  const { id: projectId } = await params;
  // Eine vertippte Kennung ist ein 404 wie ein fremdes Projekt, noch vor Anmeldung und Datenbank: Postgres lehnte sie
  // mit einem Fehler ab, und der zählt unten als Lesefehler (503 und ein Eintrag im Fehlerprotokoll je Aufruf).
  if (!isUuid(projectId)) return denied("brain", problem(404, m.projectNotFound));

  const request = await authorizeBrainRequest(req, m, projectId);
  if (request instanceof Response) return request;
  const { supabase, user, userId, project, requestedRepoUrl } = request;

  const admin = createAdminClient();
  const repoUrl = await resolveRepoUrl(admin, projectId, userId, requestedRepoUrl, m);
  if (repoUrl instanceof Response) return repoUrl;

  // 4. BYOK, Zugang zum Server-Key, Grenzen: dieselbe Kette wie /api/chat (server/model-call.ts), weil dahinter
  //    derselbe Kostentreiber steht, ein Modellaufruf auf dem Server-Key. Eigenes, knappes
  //    Stundenlimit statt der 120 des Chats: eine Analyse liest ein ganzes Repo und ist damit die
  //    teuerste Einzelaktion der App. Fünf pro Stunde decken jedes echte Arbeitsmuster ab (man
  //    analysiert ein Projekt einmal und danach, wenn sich Quellen ändern) und deckeln die
  //    GitHub-Requests gleich mit. Kein Stub-Modus: eine erfundene Faktenliste ist schlimmer als
  //    gar keine, weil sie danach in JEDEN Prompt dieses Projekts wandert, deshalb auch in der
  //    Entwicklung eine klare Absage statt einer Platzhalterantwort.
  const allowance = await reserveModelCall({
    supabase,
    userId,
    appMetadata: user.app_metadata,
    m,
    checkHourlyLimit: () => rateLimit(rateLimitKey(req, "brain", userId), { limit: 5, windowMs: 60 * 60 * 1000 }),
    texts: {
      tooMany: m.brainTooMany,
      budget: m.brainBudget,
      notConfigured: m.brainNotConfigured,
      unavailable: m.brainUnavailable,
    },
    stubOutsideProduction: false,
  });
  if (allowance instanceof Response) return allowance;
  const { override, releaseReservations } = allowance;

  // 5. Status auf „läuft" setzen, damit ein Reload den Spinner zeigt statt
  //    einen scheinbar unveränderten Leerzustand.
  const startedAt = Date.now();
  const { error: startError } = await admin.from("project_brains").upsert(
    {
      project_id: projectId,
      user_id: userId,
      status: "analyzing",
      repo_url: repoUrl,
      error_code: null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "project_id" }
  );
  // Scheitert das Anlegen der Zeile, liefe die bezahlte Analyse ins Leere: das abschließende update fände keine Zeile,
  // in der es das Ergebnis speichern könnte. Also gar nicht erst starten.
  if (startError) {
    await releaseReservations();
    captureError("brain.start_failed", startError, { userId, projectId });
    return problem(503, m.brainUnavailable);
  }

  try {
    return await analyzeAndSave({ req, supabase, admin, userId, projectId, project, repoUrl, override, startedAt, m });
  } catch (err) {
    // Der Aufruf hat nichts Verwertbares geliefert, also auch nichts gekostet, was jemandem angerechnet werden sollte,
    // dieselbe Logik wie im Chat. Ausnahme: das Modell hat geliefert und nur das Speichern scheiterte.
    if (!(err instanceof BrainSaveError)) await releaseReservations();
    return reportAnalysisFailure(err, { admin, projectId, userId, byok: Boolean(override), startedAt, m });
  }
}

/** Löscht das Gedächtnis eines Projekts wieder. */
export async function DELETE(req: Request, { params }: Params) {
  // Die Sprache der Fehlermeldungen: die der App (Cookie pp-locale).
  const m = requestT(req).t.api;
  const { id: projectId } = await params;
  // Wie in POST: eine Kennung, die keine UUID ist, ist ein 404, bevor Postgres sie ablehnt.
  if (!isUuid(projectId)) return denied("brain", problem(404, m.projectNotFound));

  let supabase: Awaited<ReturnType<typeof createClient>>;
  try {
    supabase = await createClient();
  } catch {
    return problem(503, m.unavailableShort);
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return denied("brain", problem(401, m.signInRequired));
  const unproven = await secondFactorRefusal("brain", supabase, user, m.secondFactorRequired);
  if (unproven) return unproven;

  // Auch hier zuerst die Eigentümerschaft über den RLS-gebundenen Client, weil
  // das Löschen darunter am Service-Role-Client hängt.
  const { data: project, error: projectError } = await supabase
    .from("projects")
    .select("id")
    .eq("id", projectId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (projectError) {
    captureError("brain.project_read_failed", projectError, { userId: user.id, projectId });
    return problem(503, m.brainUnavailable);
  }
  if (!project) return denied("brain", problem(404, m.projectNotFound), { userId: user.id, projectId });

  const admin = createAdminClient();
  const { error } = await admin
    .from("project_brains")
    .delete()
    .eq("project_id", projectId)
    .eq("user_id", user.id);

  if (error) {
    captureError("brain.delete_failed", error, { userId: user.id, projectId });
    return problem(500, m.deleteFailed);
  }

  return NextResponse.json({ status: "idle" as const });
}

async function authorizeBrainRequest(req: Request, m: Messages["api"], projectId: string) {
  // 1. Session vor dem Body: ohne Anmeldung liest und parst die Route keinen Body, nur um dann 401 zu sagen.
  let supabase: Awaited<ReturnType<typeof createClient>>;
  try {
    supabase = await createClient();
  } catch {
    return problem(503, m.brainUnavailable);
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return denied("brain", problem(401, m.signInRequired));
  const unproven = await secondFactorRefusal("brain", supabase, user, m.secondFactorRequired);
  if (unproven) return unproven;
  const userId = user.id;

  const read = await readBody(req, m);
  if (read instanceof Response) return read;

  const parsed = brainRequestSchema.safeParse(read.body ?? {});
  if (!parsed.success) return problem(400, m.unprocessable);

  // 2. Eigentümerschaft. Explizites user_id neben RLS, hier nicht nur
  //    Defense-in-depth: die Schreibzugriffe unten laufen über den
  //    Service-Role-Client, für den RLS gar nicht greift, also ist das hier
  //    die einzige Stelle, die „gehört dir" überhaupt noch feststellt.
  const { data: project, error: projectError } = await supabase
    .from("projects")
    .select("name, type")
    .eq("id", projectId)
    .eq("user_id", userId)
    .maybeSingle();
  // Ein Lesefehler ist kein "nicht gefunden": 503, nicht 404.
  if (projectError) {
    captureError("brain.project_read_failed", projectError, { userId, projectId });
    return problem(503, m.brainUnavailable);
  }
  // Fremd und nicht vorhanden bekommen dieselbe Antwort — sonst verrät die
  // Route, welche Projekt-IDs existieren.
  if (!project) return denied("brain", problem(404, m.projectNotFound), { userId, projectId });
  return { supabase, user, userId, project, requestedRepoUrl: parsed.data.repoUrl };
}

async function resolveRepoUrl(
  admin: ReturnType<typeof createAdminClient>,
  projectId: string,
  userId: string,
  requested: string | null | undefined,
  m: Messages["api"]
): Promise<string | null | Response> {
  // 3. Repo-URL auflösen: mitgeschickte gewinnt, sonst die gespeicherte.
  const { data: existing, error: existingError } = await admin
    .from("project_brains")
    .select("repo_url")
    .eq("project_id", projectId)
    .eq("user_id", userId)
    .maybeSingle();
  // Ohne die gespeicherte Adresse würde das upsert unten ein hinterlegtes Repo stillschweigend löschen.
  if (existingError) {
    captureError("brain.brain_read_failed", existingError, { userId, projectId });
    return problem(503, m.brainUnavailable);
  }

  let repoUrl: string | null = existing?.repo_url ?? null;
  if (requested !== undefined) {
    const raw = requested;
    if (raw === null || raw === "") {
      repoUrl = null;
    } else {
      const ref = parseGithubRepoUrl(raw);
      if (!ref) {
        return problem(400, m.repoInvalid, {
          code: "repo_invalid_url",
        });
      }
      repoUrl = ref.url;
    }
  }
  return repoUrl;
}

async function analyzeAndSave(ctx: {
  req: Request;
  supabase: Awaited<ReturnType<typeof createClient>>;
  admin: ReturnType<typeof createAdminClient>;
  userId: string;
  projectId: string;
  project: { name: string; type: string };
  repoUrl: string | null;
  override: ModelCallAllowance["override"];
  startedAt: number;
  m: Messages["api"];
}): Promise<Response> {
  const { req, supabase, admin, userId, projectId, project, repoUrl, override, startedAt, m } = ctx;
  const collected = await collectBrainSources(supabase, userId, projectId, {
    projectName: project.name,
    repoUrl,
    signal: req.signal,
  });

  const { facts, model } = await analyzeProjectBrain(collected.input, {
    override: override ?? undefined,
    signal: req.signal,
    // Das Gedächtnis erscheint in der Rail, also in der Sprache der App.
    language: LOCALE_ENGLISH_NAMES[requestT(req).locale],
    // Ein Lebenslauf braucht andere Fragen als ein Repository (#154).
    kind: projectKind(project.type),
  });

  const analyzedAt = new Date().toISOString();
  const { data: saved, error: saveError } = await admin
    .from("project_brains")
    .update({
      status: "ready",
      facts,
      sources: collected.sources,
      source_digest: collected.digest,
      repo_url: collected.repoUrl,
      repo_ref: collected.repoRef,
      model,
      error_code: null,
      analyzed_at: analyzedAt,
      updated_at: analyzedAt,
    })
    .eq("project_id", projectId)
    .eq("user_id", userId)
    .select("project_id");
  // Nicht gespeichert heißt nicht fertig, aber das Modell hat gearbeitet: die Reservierungen bleiben (wie der Chat bei
  // persist_failed), der catch unten meldet den Fehler und setzt den Status.
  if (saveError) throw new BrainSaveError("project_brains update failed", { cause: saveError });
  // Keine Zeile getroffen: das Gedächtnis oder das ganze Projekt wurde während der Analyse gelöscht, die Analyse darf
  // bis zu maxDuration laufen. Kein "ready" für ein Ergebnis, das nach dem Neuladen fehlt, sondern dieselbe Antwort wie
  // für ein Projekt, das es nicht gibt. Die Reservierungen bleiben auch hier, das Modell hat gearbeitet.
  if (!saved?.length) {
    logEvent("brain.analysis_discarded", {
      userId,
      projectId,
      byok: Boolean(override),
      model,
      latencyMs: Date.now() - startedAt,
    });
    return denied("brain", problem(404, m.projectNotFound), { userId, projectId });
  }
  await rememberRepoHead(collected.repoUrl, collected.repoRef);

  logEvent("brain.analyzed", {
    userId,
    projectId,
    byok: Boolean(override),
    model,
    sources: collected.sources.length,
    images: collected.input.images.length,
    hasRepo: Boolean(collected.input.repo),
    confidence: facts.confidence,
    latencyMs: Date.now() - startedAt,
  });

  return NextResponse.json({
    status: "ready" as const,
    facts: facts satisfies ProjectBrainFacts,
    sources: collected.sources,
    sourceDigest: collected.digest,
    repoUrl: collected.repoUrl,
    model,
    analyzedAt,
  });
}
