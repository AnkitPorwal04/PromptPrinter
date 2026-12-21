import { NextResponse } from "next/server";
import { dependenciesReachable } from "@/server/health-probe";
import { isSelfHosted } from "@/server/self-hosted";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Two checks, both without sign-in, because an uptime watcher has no session:
// - /api/health: is the process running and is the necessary configuration set. Without a network call; the container's
//   healthcheck (docker-compose.prod.yml) asks this, and an outage at Supabase or Upstash doesn't make the container sick.
// - /api/health?deep=1: in addition database and Redis answer (server/health-probe.ts). This address is for the uptime watcher.
// The answer gives nothing away: never versions, host names or providers, and never what is missing or down.
const REQUIRED_FOR_SIGNED_IN_USE = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
] as const;

// In single operation the rate limit counts in memory (server/self-hosted.ts), Upstash is missing there on purpose.
const OPTIONAL_WHEN_SELF_HOSTED: readonly string[] = ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"];

export async function GET(request: Request) {
  const selfHosted = isSelfHosted();
  const configured = REQUIRED_FOR_SIGNED_IN_USE.every(
    (name) => (process.env[name] ?? "").trim() !== "" || (selfHosted && OPTIONAL_WHEN_SELF_HOSTED.includes(name))
  );

  const deep = new URL(request.url).searchParams.get("deep") === "1";
  const healthy = configured && (!deep || (await dependenciesReachable()));

  // 503 instead of 200 with {status:"degraded"}: uptime watcher and healthcheck act on the status code.
  return NextResponse.json(
    { status: healthy ? "ok" : "degraded" },
    {
      status: healthy ? 200 : 503,
      headers: { "cache-control": "no-store" },
    }
  );
}
