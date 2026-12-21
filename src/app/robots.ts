import type { MetadataRoute } from "next";
import { APP_PREFIXES } from "@/shared/lib/app-routes";
import { siteUrl } from "@/shared/lib/site-url";

// The public pages may be indexed, the signed-in app and the API may not. The sitemap's address comes from siteUrl() like the auth
// redirects: a hard-coded domain would point to a foreign site on another installation.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      // The whole signed-in app, from the same list as the proxy (shared/lib/app-routes.ts), so no second copy of it deviates.
      // robots.txt doesn't make the paths invisible but keeps well-behaved crawlers from indexing them.
      // Deliberately ONE group for `*` and none of its own for GPTBot, ClaudeBot, PerplexityBot and co.: a crawler with a group of its
      // own ignores `*` completely, the disallow list would then have to be repeated per bot. That way the same applies to AI crawlers as
      // to Google: everything public is allowed.
      disallow: ["/api/", ...APP_PREFIXES],
    },
    sitemap: siteUrl("/sitemap.xml"),
  };
}
