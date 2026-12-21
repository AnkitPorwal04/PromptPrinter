// The one check of whether a whole text is a UUID, for every identifier from outside (address, request). Postgres rejects anything
// else with an error, and a read error throws on the pages (orThrow): a mistyped address should be a 404, no error page. Whoever
// searches for UUIDs inside a text (speed-insights-event.ts) needs a pattern of their own.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID.test(value);
}
