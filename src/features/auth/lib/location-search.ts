import { safeNextPath } from "@/shared/lib/site-url";

// Sign-in, sign-up and the second factor are statically prerendered and arrive from the CDN with the form ready. The server doesn't
// know the query then: with `useSearchParams` Next prerenders the page without the form (the HTML would hold only the title, and
// on slow 4G the form would come only after about 5 s). So these pages read `next` and `error` only in the browser, from
// `window.location`, and only in handlers and effects, never while rendering: server and browser then render the same, and there is
// no difference at hydration.

/** A value from the current address's query. Call only in the browser, in handlers and effects. */
export function locationSearchParam(name: string): string | null {
  return new URLSearchParams(window.location.search).get(name);
}

/** Where to go after signing in (`?next=`), checked by `safeNextPath`, otherwise the chat. */
export function nextPathFromLocation(): string {
  return safeNextPath(locationSearchParam("next"));
}
