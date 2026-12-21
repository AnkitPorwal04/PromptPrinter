import type { Metadata } from "next";

/**
 * Owner verification for Google Search Console and Bing Webmaster Tools.
 *
 * Both services show how the site does in search (queries, indexed pages, crawl errors, sitemap status) only once it is proven that
 * one controls the site. The way without DNS access is a meta tag in the `<head>` of the start page whose value the respective
 * service dictates.
 *
 * The value comes from the environment instead of the code so a fork or a preview deployment doesn't pose as owner of this
 * property. It is no secret (it stands readable for everyone in the HTML), but deliberately carries no `NEXT_PUBLIC_`: it is read
 * only here, when building the root layout.
 *
 * Not set means no tag. The root layout is static, so a new variable takes effect only after a new deployment.
 */
export function siteVerification(
  env: Record<string, string | undefined> = process.env
): Metadata["verification"] {
  const google = env.GOOGLE_SITE_VERIFICATION?.trim();
  const bing = env.BING_SITE_VERIFICATION?.trim();
  if (!google && !bing) return undefined;

  return {
    ...(google ? { google } : {}),
    ...(bing ? { other: { "msvalidate.01": bing } } : {}),
  };
}
