import { Navbar } from "@/features/marketing/components/navbar";
import { Footer } from "@/features/marketing/components/footer";
import { organizationJsonLd, websiteJsonLd } from "@/features/marketing/lib/site-schema";
import { JsonLd } from "@/shared/ui/json-ld";

// The shell of the public website: one navbar, one footer, one <main>. Navbar and footer have a single caller, so a change to the
// public shell (nav item, cookie notice, skip link, analytics) is a change in one place.
//
// Navbar and footer stand NEXT TO <main>, not inside it (#144). A <header> or <footer> inside <main> is no longer a landmark for
// screen readers (banner, contentinfo), then there would be only one main region that includes head and foot. The shell is a
// <div className="relative">: it carries the positioning that <main> used to carry (absolutely placed parts of pages and footer
// refer to the same rectangle).
// The skip link stands in the navbar and points to #main-content. Every page sets this target itself on its first content section
// (hero, PageHeader, LegalShell, DocsShell), not on <main>: that way it also skips what stands in <main> before the actual text (the
// help's sidebar).
// Sitewide identity for search engines (knowledge panel candidate) and for generative engines, which look for basic facts about a
// brand first when answering a question. Only at this layout level, not in the root layout: it wraps exactly the indexable pages,
// not the signed-in app, which robots.ts excludes from crawling anyway. The nodes live in features/marketing/lib/site-schema.ts,
// address and email come there from the same LEGAL source as legal notice and privacy.

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative">
      <JsonLd data={organizationJsonLd()} />
      <JsonLd data={websiteJsonLd()} />
      <Navbar />
      <main>{children}</main>
      <Footer />
    </div>
  );
}
