"use client";

import { SpeedInsights } from "@vercel/speed-insights/next";
import { scrubSpeedInsightsEvent } from "@/shared/lib/speed-insights-event";

/**
 * The client part of Vercel Speed Insights. Whether it is rendered at all is decided by `SiteSpeedInsights`
 * (site-speed-insights.tsx) on the server.
 *
 * A client component of its own because `beforeSend` is a function and a function can't pass as a prop from a server into a client
 * component: the shortening of the addresses (`scrubSpeedInsightsEvent`) must sit here.
 */
export function SpeedInsightsClient() {
  return <SpeedInsights beforeSend={scrubSpeedInsightsEvent} />;
}
