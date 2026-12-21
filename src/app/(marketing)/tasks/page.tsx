import type { Metadata } from "next";
import Link from "next/link";
import { Byline } from "@/features/marketing/components/byline";
import {
  TASK_GUIDES,
  TASK_GUIDES_UPDATED,
  taskGuideHref,
} from "@/features/marketing/lib/task-guides";
import { FadeIn } from "@/shared/motion/fade-in";
import { Rise } from "@/shared/motion/rise";
import { pageMetadata } from "@/shared/lib/page-metadata";
import { siteUrl } from "@/shared/lib/site-url";
import { JsonLd } from "@/shared/ui/json-ld";

export const metadata: Metadata = pageMetadata({
  title: "What an AI needs to know for your task",
  description:
    "Which details an AI needs for a letter, a website, a database, a security review or a study plan, each with an example prompt.",
  path: "/tasks",
});

// The overview of the task pages. Written like the help and the comparisons, not in Finn's first person: a page that explains what
// an AI needs to know should also hold true for someone who doesn't use PromptPrinter.
export default function AufgabenPage() {
  const base = siteUrl();

  const itemListJsonLd = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    itemListElement: TASK_GUIDES.map((guide, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: guide.question,
      url: `${base}${taskGuideHref(guide.slug)}`,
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
            Tasks
          </p>
          <h1 className="text-balance text-[40px] md:text-[56px] leading-[1.05] tracking-[-0.04em] font-semibold text-foreground">
            What an AI needs to know <span className="gradient-text">so the prompt hits the mark.</span>
          </h1>
          <p className="mt-6 text-[17px] leading-[1.6] text-secondary">
            An AI works with what&apos;s in the prompt and fills the gaps with its own assumptions. Which details
            matter differs from task to task. Five tasks, each with the details that change the result and an
            example prompt.
          </p>
          <Byline updated={TASK_GUIDES_UPDATED} className="mt-5" />
        </Rise>
      </section>

      <section className="container-x pb-16">
        <FadeIn>
          <ul className="max-w-3xl border-t border-border">
            {TASK_GUIDES.map((guide, index) => (
              <li key={guide.slug} className="border-b border-border">
                <Link
                  href={taskGuideHref(guide.slug)}
                  className="group flex gap-5 py-5 transition-colors hover:bg-surface/60"
                >
                  <span className="mt-0.5 w-6 shrink-0 text-[12px] font-mono tabular-nums text-tertiary transition-colors group-hover:text-accent-text">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[16px] font-medium text-foreground">{guide.question}</span>
                    <span className="mt-1 block text-[14px] leading-[1.6] text-secondary">{guide.summary}</span>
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
              Where do the examples come from?
            </h2>
            <p>
              The examples are written by hand, following the rules Finn uses for his questions in
              PromptPrinter: one bundled question, only about what matters for the task, personal details as
              placeholders, nothing made up. They don&apos;t come from real conversations, and there are no
              measurements next to them, because there aren&apos;t any.
            </p>
            <p>
              How the chat works is explained in the <Link href="/docs/chat-with-finn">Help</Link>. When going
              through a question first is worth it, and when it isn&apos;t, is covered in the{" "}
              <Link href="/compare">comparisons</Link>.
            </p>
          </div>
        </FadeIn>
      </section>
    </>
  );
}
