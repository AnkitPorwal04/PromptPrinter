import "server-only";

import { redis } from "@/server/security/redis-client";
import { createAdminClient } from "@/server/supabase/admin";
import { captureError } from "@/shared/lib/observability";

// Die tiefe Prüfung von /api/health: erreicht der Server die Datenbank und Redis. Ohne Redis-Client (Einzelbetrieb) zählt
// nur die Datenbank; ob Upstash fehlen darf, entscheidet die Route an der Konfiguration.

const TIMEOUT_MS = 2000;

// /api/health ist ohne Anmeldung erreichbar. Das Ergebnis gilt deshalb je Instanz so lange weiter, und wer die Adresse in
// Schleife aufruft, erzeugt keine Last auf Datenbank und Redis.
const REUSE_MS = 10_000;

let last: { startedAt: number; reachable: Promise<boolean> } | null = null;

export function dependenciesReachable(): Promise<boolean> {
  if (!last || Date.now() - last.startedAt >= REUSE_MS) {
    last = { startedAt: Date.now(), reachable: probeAll() };
  }
  return last.reachable;
}

async function probeAll(): Promise<boolean> {
  const results = await Promise.all([
    answers("database", queryDatabase),
    redis ? answers("redis", () => redis!.ping()) : true,
  ]);
  return results.every(Boolean);
}

async function queryDatabase(signal: AbortSignal): Promise<void> {
  const { error } = await createAdminClient().from("profiles").select("id").limit(1).abortSignal(signal);
  if (error) throw error;
}

/** Wahr, wenn der Dienst innerhalb der Frist antwortet. Welcher ausfiel und warum, steht nur im Protokoll. */
async function answers(dependency: "database" | "redis", ping: (signal: AbortSignal) => Promise<unknown>): Promise<boolean> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error("health probe timed out"));
    }, TIMEOUT_MS);
  });
  try {
    await Promise.race([ping(controller.signal), deadline]);
    return true;
  } catch (error) {
    captureError("health.dependency_unreachable", error, { dependency });
    return false;
  } finally {
    clearTimeout(timer);
  }
}
