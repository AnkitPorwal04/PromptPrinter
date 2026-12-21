import type { Metadata } from "next";
import Link from "next/link";
import { FadeIn } from "@/shared/motion/fade-in";
import { Rise } from "@/shared/motion/rise";
import { AnimatedMascot } from "@/shared/brand/animated-mascot";
import { DOCS_GROUPS, DOCS_ORDER, docHref } from "@/shared/lib/docs-nav";
import { pageMetadata } from "@/shared/lib/page-metadata";

export const metadata: Metadata = pageMetadata({
  title: "Help and guides",
  description:
    "Everything PromptPrinter can do: chat with Finn, projects, files, your own API keys, plans and limits. Read it front to back or look up what you need.",
  path: "/docs",
});

// Where to go next, below the list of articles.
function DocsOutro() {
  return (
    <FadeIn>
      <p className="mb-3 text-[14px] text-secondary">
        Want to write better prompts yourself, with or without PromptPrinter? Read the{" "}
        <Link href="/prompt-engineering" className="text-accent-text underline underline-offset-2">
          prompt engineering guide
        </Link>
        .
      </p>
      <p className="mb-3 text-[14px] text-secondary">
        Not sure yet whether you need this? The{" "}
        <Link href="/compare" className="text-accent-text underline underline-offset-2">
          comparisons
        </Link>{" "}
        show when PromptPrinter is worth it and when it isn&apos;t. What an AI needs from you for a letter, a website, a
        database, a security review or a study plan is covered under{" "}
        <Link href="/tasks" className="text-accent-text underline underline-offset-2">
          Tasks
        </Link>
        .
      </p>
      <p className="text-[14px] text-secondary">
        Can&apos;t find something, or spotted a mistake?{" "}
        <Link href="/contact" className="text-accent-text underline underline-offset-2">
          Write to me
        </Link>
        , and I&apos;ll look into it.
      </p>
    </FadeIn>
  );
}

export default function DocsIndexPage() {
  // Continuous step numbers across groups: the list is one reading path, the
  // group headings only chapter it. Matches the "Step n of m" label the
  // articles themselves show.
  let step = 0;

  return (
    <>

      <section
        id="main-content"
        tabIndex={-1}
        className="container-x pt-32 md:pt-40 pb-14 focus:outline-hidden"
      >
        <Rise>
          <div className="flex flex-col gap-8 md:flex-row md:items-center md:justify-between">
            <div className="max-w-2xl">
              <p className="mb-5 text-[11px] font-mono uppercase tracking-[0.08em] text-accent-text">
                Help
              </p>
              <h1 className="text-balance text-[40px] md:text-[56px] leading-[1.05] tracking-[-0.04em] font-semibold text-foreground">
                How to <span className="gradient-text">actually use this.</span>
              </h1>
              <p className="mt-6 text-[17px] leading-[1.6] text-secondary">
                {DOCS_ORDER.length} short chapters, from signing up to your own API
                keys. Read them in order, or jump straight to whatever you&apos;re
                stuck on.
              </p>
            </div>
            <AnimatedMascot
              state="explaining"
              motion="float"
              size={150}
              className="hidden shrink-0 lg:block"
              alt="The dolphin explains the basics"
            />
          </div>
        </Rise>
      </section>

      <section className="container-x pb-24">
        <div className="max-w-3xl space-y-12">
          {DOCS_GROUPS.map((group, gi) => (
            <FadeIn key={group.title} delay={gi * 0.05}>
              <section>
                <h2 className="mb-4 text-[11px] font-mono uppercase tracking-[0.08em] text-tertiary">
                  {group.title}
                </h2>
                <ul className="border-t border-border">
                  {group.articles.map((article) => {
                    step += 1;
                    const n = step;
                    return (
                      <li key={article.slug} className="border-b border-border">
                        <Link
                          href={docHref(article.slug)}
                          className="group flex gap-5 py-5 transition-colors hover:bg-surface/60"
                        >
                          <span className="mt-0.5 w-6 shrink-0 text-[12px] font-mono tabular-nums text-tertiary transition-colors group-hover:text-accent-text">
                            {String(n).padStart(2, "0")}
                          </span>
                          <span className="min-w-0">
                            <span className="block text-[16px] font-medium text-foreground">
                              {article.title}
                            </span>
                            <span className="mt-1 block text-[14px] leading-[1.6] text-secondary">
                              {article.summary}
                            </span>
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            </FadeIn>
          ))}

          <DocsOutro />
        </div>
      </section>
    </>
  );
}
