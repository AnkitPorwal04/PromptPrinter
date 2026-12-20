import { NextResponse } from "next/server";
import { dependenciesReachable } from "@/server/health-probe";
import { isSelfHosted } from "@/server/self-hosted";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Zwei Prüfungen, beide ohne Anmeldung, weil ein Uptime-Wächter keine Sitzung hat:
//
// - /api/health: läuft der Prozess und ist die nötige Konfiguration gesetzt. Ohne Netzaufruf; der Healthcheck des
//   Containers (docker-compose.prod.yml) fragt das, und ein Ausfall bei Supabase oder Upstash macht den Container nicht krank.
// - /api/health?deep=1: dazu antworten Datenbank und Redis (server/health-probe.ts). Diese Adresse ist für den
//   Uptime-Wächter.
//
// Die Antwort verrät nichts: nie Versionen, Hostnamen oder Anbieter, und nie, was fehlt oder ausgefallen ist.
const REQUIRED_FOR_SIGNED_IN_USE = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
] as const;

// Im Einzelbetrieb zählt das Ratenlimit im Speicher (server/self-hosted.ts), Upstash fehlt dort mit Absicht.
const OPTIONAL_WHEN_SELF_HOSTED: readonly string[] = ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"];

export async function GET(request: Request) {
  const selfHosted = isSelfHosted();
  const configured = REQUIRED_FOR_SIGNED_IN_USE.every(
    (name) => (process.env[name] ?? "").trim() !== "" || (selfHosted && OPTIONAL_WHEN_SELF_HOSTED.includes(name))
  );

  const deep = new URL(request.url).searchParams.get("deep") === "1";
  const healthy = configured && (!deep || (await dependenciesReachable()));

  // 503 statt 200 mit {status:"degraded"}: Uptime-Wächter und Healthcheck handeln nach dem Statuscode.
  return NextResponse.json(
    { status: healthy ? "ok" : "degraded" },
    {
      status: healthy ? 200 : 503,
      headers: { "cache-control": "no-store" },
    }
  );
}
