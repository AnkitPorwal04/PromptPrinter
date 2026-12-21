import type { Metadata } from "next";
import Link from "next/link";
import { Byline } from "@/features/marketing/components/byline";
import {
  COMPARISONS,
  COMPARISONS_UPDATED,
  comparisonHref,
} from "@/features/marketing/lib/comparisons";
import { FadeIn } from "@/shared/motion/fade-in";
import { Rise } from "@/shared/motion/rise";
import { pageMetadata } from "@/shared/lib/page-metadata";
import { siteUrl } from "@/shared/lib/site-url";
import { JsonLd } from "@/shared/ui/json-ld";

export const metadata: Metadata = pageMetadata({
  title: "Comparisons and alternatives",
  description:
    "PromptPrinter compared with what you could do instead: ask ChatGPT directly, use a prompt template, have a prompt improved or type the task straight into an AI.",
  path: "/compare",
});

// The overview of the comparison pages. Written like the help, not in Finn's first person: a comparison in which the mascot judges
// itself reads like advertising. So it also says here when the other way is better (see the rules in comparisons.ts).
export default function VergleichPage() {
  const base = siteUrl();

  const itemListJsonLd = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    itemListElement: COMPARISONS.map((comparison, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: comparison.question,
      url: `${base}${comparisonHref(comparison.slug)}`,
    })),
  };

  return (
    <>
      <JsonLd data={itemListJsonLd} />

      <section
        id="main-content"
        tabIndex={-1}
        className="container-x pt-32 md:pt-40 pb-12 focus:outline-hidden"
      >
        <Rise className="max-w-2xl">
          <p className="mb-5 text-[11px] font-mono uppercase tracking-[0.08em] text-accent-text">
            Comparisons
          </p>
          <h1 className="text-balance text-[40px] md:text-[56px] leading-[1.05] tracking-[-0.04em] font-semibold text-foreground">
            Which way to a prompt <span className="gradient-text">suits you?</span>
          </h1>
          <p className="mt-6 text-[17px] leading-[1.6] text-secondary">
            PromptPrinter isn&apos;t the only way to a good prompt, and not always the best. Four
            comparisons with what you could do instead, including the cases where you&apos;re
            better off without it.
          </p>
          <Byline updated={COMPARISONS_UPDATED} className="mt-5" />
        </Rise>
      </section>

      <section className="container-x pb-16">
        <FadeIn>
          <ul className="max-w-3xl border-t border-border">
            {COMPARISONS.map((comparison, index) => (
              <li key={comparison.slug} className="border-b border-border">
                <Link
                  href={comparisonHref(comparison.slug)}
                  className="group flex gap-5 py-5 transition-colors hover:bg-surface/60"
                >
                  <span className="mt-0.5 w-6 shrink-0 text-[12px] font-mono tabular-nums text-tertiary transition-colors group-hover:text-accent-text">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[16px] font-medium text-foreground">
                      {comparison.question}
                    </span>
                    <span className="mt-1 block text-[14px] leading-[1.6] text-secondary">
                      {comparison.summary}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </FadeIn>
      </section>

      <section className="container-x pb-24">
        <FadeIn>
          <div className="max-w-2xl text-[15px] leading-[1.7] text-foreground/70 [&_a]:text-accent-text [&_a]:underline [&_a]:underline-offset-2 [&_p]:mb-4">
            <h2 className="mb-3 text-[20px] font-semibold tracking-[-0.01em] text-foreground">
              What are the alternatives to PromptPrinter?
            </h2>
            <p>
              Essentially four: a general AI chat, a prompt template, a prompt improver or going
              straight to the AI. None of them is wrong. They differ in who notices what&apos;s
              missing from the prompt: you, nobody, a rewording tool that only sees what&apos;s
              already there, or the AI, once it&apos;s already at work.
            </p>
            <p>
              How PromptPrinter itself works is explained in the <Link href="/docs">Help</Link>.
              It costs nothing and is <Link href="/open-source">open source</Link>.
            </p>
          </div>
        </FadeIn>
      </section>
    </>
  );
}
