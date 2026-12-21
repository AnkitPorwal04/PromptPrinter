import { FinnAtmosphere } from "@/features/marketing/components/finn-atmosphere";
import { Hero } from "@/features/marketing/components/hero";
import { HowItWorks } from "@/features/marketing/components/how-it-works";
import { ProductShowcase } from "@/features/marketing/components/product-showcase";
import { FinalCTA } from "@/features/marketing/components/final-cta";
import { JsonLd } from "@/shared/ui/json-ld";
import { softwareApplicationJsonLd } from "@/features/marketing/lib/site-schema";
import { intro as howItWorksIntro, steps, title as howItWorksTitle } from "@/features/marketing/lib/how-it-works-data";
// The start page explains the product in one go, "Features" in the navbar is an anchor on it (#features on HowItWorks), not a page
// of its own: one explanation, in one place. What it costs (nothing) and how to run it yourself stands on /open-source, not here.
// The order is the argument, in the order in which the questions come: Finn shows the flow (hero), how it goes (HowItWorks), where
// one works (ProductShowcase), then the invitation (FinalCTA). No feature grid, no price or questions section: they would repeat
// what the sections already say (CLAUDE.md, brand principles).
// HowTo markup: the same three steps that HowItWorks actually renders (steps from how-it-works.tsx), for answer engines that want
// to answer a "how does X work" question directly as a step list instead of first summarising the whole page.
const howToJsonLd = {
  "@context": "https://schema.org",
  "@type": "HowTo",
  name: howItWorksTitle,
  description: howItWorksIntro,
  step: steps.map((s) => ({
    "@type": "HowToStep",
    name: s.title,
    text: s.body,
  })),
};

export default function HomePage() {
  return (
    <>
      <JsonLd data={softwareApplicationJsonLd()} />
      <JsonLd data={howToJsonLd} />
      <FinnAtmosphere />
      <Hero />
      <HowItWorks />
      <ProductShowcase />
      <FinalCTA />
    </>
  );
}
