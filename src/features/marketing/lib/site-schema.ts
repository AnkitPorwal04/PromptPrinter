import { LOCALES } from "@/shared/i18n/locales";
import { LEGAL } from "@/shared/lib/legal";
import { SITE_DESCRIPTION } from "@/shared/lib/site-description";
import { siteUrl } from "@/shared/lib/site-url";
import { AUTHOR_PATH, entityIds } from "./entity-ids";
import { FREE_OFFER_TEXT, REPO_URL } from "./open-source";

// The structured data several pages share: the organisation and the website in the layout of all public pages, the software on the
// start page, the person on /about. Every node stands here once and carries its fixed @id (entity-ids.ts); article, website and
// software point to it with the same @id.
//
// `organization.sameAs` names exactly the repository the footer links on every public page: structured data may not claim anything
// the page doesn't show. Another profile is added only when a page shows it.

const [postalCode, ...cityParts] = LEGAL.postalCity.split(" ");

/** Reference to the person with name, so a page that doesn't carry the node itself also knows the author. */
export function personRef() {
  const base = siteUrl();
  return { "@type": "Person", "@id": entityIds().person, name: LEGAL.operator, url: `${base}${AUTHOR_PATH}` };
}

/** Reference to the organisation with name and logo, for an article's publisher. */
export function organizationRef() {
  const base = siteUrl();
  return {
    "@type": "Organization",
    "@id": entityIds().organization,
    name: "PromptPrinter",
    url: base,
    logo: { "@type": "ImageObject", url: `${base}/apple-icon.png` },
  };
}

export function organizationJsonLd() {
  const base = siteUrl();
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": entityIds().organization,
    name: "PromptPrinter",
    url: base,
    logo: `${base}/apple-icon.png`,
    description: SITE_DESCRIPTION,
    founder: personRef(),
    email: LEGAL.email,
    sameAs: [REPO_URL],
    address: {
      "@type": "PostalAddress",
      streetAddress: LEGAL.street,
      postalCode,
      addressLocality: cityParts.join(" "),
      addressCountry: "CH",
    },
  };
}

export function websiteJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": entityIds().website,
    name: "PromptPrinter",
    url: siteUrl(),
    description: SITE_DESCRIPTION,
    inLanguage: "en",
    publisher: { "@id": entityIds().organization },
  };
}

// An offer at price 0: PromptPrinter costs nothing (/open-source). Deliberately NO `aggregateRating`: there are no real ratings, an
// invented number would be exactly the structured-data abuse Google penalises. The category is Kasum's decision (#127) and stays as
// it is.
export function softwareApplicationJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    "@id": entityIds().software,
    name: "PromptPrinter",
    url: siteUrl(),
    description: SITE_DESCRIPTION,
    applicationCategory: "DeveloperApplication",
    operatingSystem: "Web",
    // The app's interface; the help names the languages in the article "Account and data".
    inLanguage: [...LOCALES],
    publisher: { "@id": entityIds().organization },
    offers: [
      {
        "@type": "Offer",
        name: "Free",
        price: "0.00",
        priceCurrency: "EUR",
        description: FREE_OFFER_TEXT,
      },
    ],
  };
}

export function profilePageJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    url: siteUrl(AUTHOR_PATH),
    mainEntity: personRef(),
  };
}
