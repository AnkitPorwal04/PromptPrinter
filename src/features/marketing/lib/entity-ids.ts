import { siteUrl } from "@/shared/lib/site-url";

/** Where the author is introduced. Byline and JSON-LD point to the same page. */
export const AUTHOR_PATH = "/about";

/**
 * The fixed `@id`s of the nodes several pages share. Whoever names an organisation, the author or the website names it under this
 * address, so a parser recognises the hits as the same thing and not just by equal names. The addresses are never fetched, they are
 * names.
 */
export function entityIds() {
  const base = siteUrl();
  return {
    organization: `${base}/#organization`,
    website: `${base}/#website`,
    software: `${base}/#software`,
    person: `${base}${AUTHOR_PATH}#person`,
  };
}
