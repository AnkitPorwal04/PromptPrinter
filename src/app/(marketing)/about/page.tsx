import type { Metadata } from "next";
import Link from "next/link";
import { FadeIn } from "@/shared/motion/fade-in";
import { Rise } from "@/shared/motion/rise";
import { AnimatedMascot } from "@/shared/brand/animated-mascot";
import { Button } from "@/shared/ui/button";
import { JsonLd } from "@/shared/ui/json-ld";
import { profilePageJsonLd } from "@/features/marketing/lib/site-schema";
import { LEGAL } from "@/shared/lib/legal";
import { LICENSE_URL, REPO_URL, SELF_HOSTING_DOC_PATH } from "@/features/marketing/lib/open-source";
import { pageMetadata } from "@/shared/lib/page-metadata";

export const metadata: Metadata = pageMetadata({
  title: "About PromptPrinter: who builds it and why",
  titleStandsAlone: true,
  description:
    "Who is behind PromptPrinter, why it exists and what I promise you while I build it on my own.",
  path: "/about",
});

// The one page written in the founder's own voice rather than Finn's. The
// brand rule (marketing copy speaks as Finn) is deliberately suspended here:
// an "about" page in a mascot's voice would hide exactly the thing the page
// exists to show, that there's one actual person behind this.

const PROMISES = [
  {
    title: "No ads",
    body: "None, anywhere. No banner, no sponsored tip, no tracking pixel that I sell to anyone. If a tool is meant to help you think, it mustn't try to distract you at the same time.",
  },
  {
    title: "With your own key, it costs nothing",
    body: "For good, not for 14 days. You already pay your provider for using the model, so I don't need to hold out my hand as well.",
  },
  {
    title: "I tell you what it can't do",
    body: "This is a beta, built by one person. There's no on-call support and no uptime guarantee. What's missing is written in the Help instead of being glossed over in the marketing.",
  },
];

// The person every author line links to (byline, article-schema.ts). The node lives in features/marketing/lib/site-schema.ts: only
// name and address of the site, no more than the visible text says, and structured data may claim nothing the page doesn't show.

export default function UeberPage() {
  return (
    <>
      <JsonLd data={profilePageJsonLd()} />

      <section
        id="main-content"
        tabIndex={-1}
        className="container-x pt-32 md:pt-40 pb-4 focus:outline-hidden"
      >
        <Rise>
          <div className="flex flex-col gap-10 md:flex-row md:items-center md:justify-between">
            <div className="max-w-2xl">
              <p className="mb-5 text-[11px] font-mono uppercase tracking-[0.08em] text-accent-text">
                About PromptPrinter
              </p>
              <h1 className="text-balance text-[40px] md:text-[58px] leading-[1.05] tracking-[-0.04em] font-semibold text-foreground">
                One person, one dolphin,{" "}
                <span className="gradient-text">one very specific annoyance.</span>
              </h1>
            </div>
            <AnimatedMascot
              state="welcoming"
              motion="float"
              size={160}
              className="hidden shrink-0 lg:block"
              alt="Finn the dolphin, waving"
            />
          </div>
        </Rise>
      </section>

      <section className="container-x pb-20">
        <Rise delay={0.1}>
          <div className="max-w-2xl text-[16px] leading-[1.75] text-foreground/70 [&_a]:text-accent-text [&_a]:underline [&_a]:underline-offset-2 [&_p]:mb-5">
            <p>
              I&apos;m Kasum, I&apos;m learning computer science in Basel, and
              PromptPrinter is my first product of my own. No team, no investors,
              no office. Evenings and weekends.
            </p>
            <p>
              It started with something I noticed about myself. I work with
              AI a lot, and I kept making the same mistake: I type three
              sentences, hit Enter, and the AI gets going straight away. It
              doesn&apos;t ask who the text is for. It doesn&apos;t ask how
              detailed it can be or what to leave out. It doesn&apos;t ask
              anything at all, it <em>guesses</em>. And when it guesses wrong,
              I only notice in the result and get to go round again. Every one
              of those rounds costs time, and depending on the tool, credits
              too.
            </p>
            <p>
              The annoying part: I could have given it every missing detail.
              It&apos;s just that nobody asked.
            </p>
            <p>
              That&apos;s exactly what Finn does. He&apos;s the dolphin you talk
              to here, and his whole job is to ask properly, once, before you
              pour the prompt into your AI. One bundled question, only about
              what matters for your task: for a text, for example, who it&apos;s
              for and how it should sound; for a database, what gets stored
              and how it all fits together. After that you get a prompt that
              stands on its own.
            </p>
            <p>
              That&apos;s no great technical feat. It&apos;s the step you skip
              because you&apos;re in a hurry, and that&apos;s exactly why it
              costs you time.
            </p>
          </div>
        </Rise>
      </section>

      <section aria-labelledby="about-code" className="container-x pb-20">
        <FadeIn>
          <div className="max-w-2xl text-[16px] leading-[1.75] text-foreground/70 [&_a]:text-accent-text [&_a]:underline [&_a]:underline-offset-2 [&_p]:mb-5">
            <h2
              id="about-code"
              className="mb-4 text-[26px] md:text-[32px] leading-[1.15] tracking-[-0.02em] font-semibold text-foreground"
            >
              The code is open
            </h2>
            <p>
              PromptPrinter is open source. All the code is on{" "}
              <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
                GitHub
              </a>
              , under the{" "}
              <a href={LICENSE_URL} target="_blank" rel="noopener noreferrer">
                MIT License
              </a>
              : you may read it, use it, change it and pass it on. The only
              exceptions are the name, the logo and the images of Finn.
            </p>
            <p>
              If you&apos;d rather run PromptPrinter yourself, you don&apos;t need
              an account with me, just a free model on your own computer. How
              that works is in the Help under{" "}
              <Link href={SELF_HOSTING_DOC_PATH}>Self-hosting</Link>. And if you
              want to see how it&apos;s built first: the tests, the database
              rules and a changelog with the reasons behind the decisions are
              all in the same repo.
            </p>
          </div>
        </FadeIn>
      </section>

      <section className="container-x pb-20">
        <FadeIn>
          <h2 className="mb-8 text-[26px] md:text-[32px] leading-[1.15] tracking-[-0.02em] font-semibold text-foreground">
            What I promise you
          </h2>
          <div className="grid max-w-4xl gap-4 md:grid-cols-3">
            {PROMISES.map((p, i) => (
              <FadeIn key={p.title} delay={i * 0.07}>
                <div className="card-surface h-full p-5">
                  <h3 className="text-[15px] font-semibold text-foreground">
                    {p.title}
                  </h3>
                  <p className="mt-2 text-[14px] leading-[1.6] text-secondary">
                    {p.body}
                  </p>
                </div>
              </FadeIn>
            ))}
          </div>
        </FadeIn>
      </section>

      <section className="container-x pb-24">
        <FadeIn>
          <div className="max-w-2xl text-[16px] leading-[1.75] text-foreground/70 [&_a]:text-accent-text [&_a]:underline [&_a]:underline-offset-2 [&_p]:mb-5">
            <h2 className="mb-4 text-[26px] md:text-[32px] leading-[1.15] tracking-[-0.02em] font-semibold text-foreground">
              If something is broken
            </h2>
            <p>
              Then write to me. With a solo project, that isn&apos;t a
              support ticket in a queue but an email that lands on my phone.
              I can&apos;t guarantee a response time, but I take bugs
              seriously, and usually more quickly than any ticket system
              would.
            </p>
            <p>
              <Link href="/contact">Contact page</Link>, or straight to{" "}
              <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a>.
            </p>
          </div>
        </FadeIn>

        <FadeIn>
          <div className="mt-10 flex flex-wrap gap-3">
            <Button asChild variant="primary">
              <Link href="/signup">Try it</Link>
            </Button>
            <Button asChild variant="ghost">
              <Link href="/docs">Read the help first</Link>
            </Button>
          </div>
        </FadeIn>
      </section>

    </>
  );
}
