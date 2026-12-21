// Runs once per server start (Next.js instrumentation hook). The only thing
// wired up here is the environment check from QA finding S-2, so a deployment
// that is missing something load-bearing says so at boot instead of failing at
// the first signed-in request with an unrelated-looking error.
export async function register() {
  // The hook also runs on the edge runtime, where process.env is a different,
  // smaller surface and this check would be misleading. Node only.
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { assertEnv } = await import("@/server/env");
  assertEnv();

  // Hooks the webhook delivery onto the logging seam (observability.ts). This happens here instead of through a top-level import in
  // observability.ts, because that module is isomorphic: (app)/error.tsx reports client crashes through the same function. A static
  // import would pull @upstash/redis into a 71.7 KB client chunk for code that does nothing without server env anyway. So it is
  // registered only where the sink can fire: on the Node server, once per start (or per cold start).
  const [{ registerAlertSink }, { dispatchAlert }] = await Promise.all([
    import("@/shared/lib/observability"),
    import("@/server/observability/alerting"),
  ]);
  registerAlertSink((level, event, context) => void dispatchAlert(level, event, context));
}
