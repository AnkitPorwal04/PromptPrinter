import "server-only";

/**
 * An OPTIONAL environment variable: empty, only whitespace and unset are the same thing, `undefined`. Otherwise the value
 * without whitespace at the edges.
 *
 * Why not `process.env.X ?? default`: `??` only kicks in for `undefined`. An EMPTY `ZAI_MODEL=` (an empty field in Vercel, a
 * line `X=` in an .env) gave an empty model instead of the default, and every request went to the provider with
 * `"model": ""`. Same line as `isBlank` in env.ts and `llm-failover.ts`, which already trim.
 *
 * The edge counts too: a line break picked up when pasting behind a key makes the Authorization header invalid (fetch
 * throws, and from the user's view "provider unreachable").
 */
export function optionalEnv(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}
