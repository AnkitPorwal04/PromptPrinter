/**
 * Central operator and legal details for the legal notice, privacy policy and terms, plus for the contact page, help and
 * `llms.txt`. All pages are English, so the values are too.
 *
 * No placeholders stand in it, and `legal.test.ts` pins that: these values are RENDERED IN THE LEGAL TEXTS, so a `[PLACEHOLDER]`
 * would stand literally on a public page and make the statement legally worthless instead of merely looking unsightly.
 */
export const LEGAL = {
  /** Full name or company of the operator. */
  operator: "Kasum Bajrami",
  street: "Riehenstrasse 80",
  postalCity: "4058 Basel",
  country: "Switzerland",
  /** Contact email for user and data-protection requests. */
  email: "kasumbajrami7@gmail.com",
  /** Optional: commercial register / UID number. Leave empty ⇒ the line is omitted. */
  companyId: "",
  /** Region in which Supabase stores the data: the project lives in `eu-west-1`, so AWS Ireland. */
  dataRegion: "EU (Ireland)",
  /** Provider that hosts the app. */
  appHost: "Vercel Inc., USA",
  /** Place of jurisdiction for the terms. */
  jurisdiction: "Basel-Stadt",
  /**
   * Last update of the legal texts (applies to all five together, incl. /cookies and /acceptable-use), written British-style like the
   * pages. The sitemap reads the date through `isoFromEnglishDate` (shared/lib/english-date.ts), another format breaks the sitemap's test.
   */
  lastUpdated: "30 November 2026",
} as const;
