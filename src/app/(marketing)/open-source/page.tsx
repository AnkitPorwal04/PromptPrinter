import type { Metadata } from "next";
import Link from "next/link";
import { FadeIn } from "@/shared/motion/fade-in";
import { Rise } from "@/shared/motion/rise";
import { AnimatedMascot } from "@/shared/brand/animated-mascot";
import { Button } from "@/shared/ui/button";
import { GithubIcon } from "@/shared/ui/github-icon";
import { LICENSE_URL, REPO_URL, SELF_HOSTING_DOC_PATH } from "@/features/marketing/lib/open-source";
import { cliStartCommand } from "@/features/marketing/lib/terminal-data";
import { pageMetadata } from "@/shared/lib/page-metadata";

export const metadata: Metadata = pageMetadata({
  title: "Free and open source",
  description:
    "PromptPrinter costs nothing and is open source: three free prompts in the browser, then your own AI key. Or run it yourself, with your own model.",
  path: "/open-source",
});

// The page that says what PromptPrinter costs: nothing. It names no price and no plan, but the three ways to Finn (in the browser
// with free prompts and an own key, self-run, the terminal app without an account) and the licence. Deliberately running text with
// headings instead of cards: three tiles of equal size would read like tariffs, and there are no tariffs. The GitHub addresses
// stand in features/marketing/lib/open-source.ts.

const PROSE =
  "text-[16px] leading-[1.75] text-foreground/70 [&_a]:text-accent-text [&_a]:underline [&_a]:underline-offset-2 [&_p]:mb-5";
const H2 = "mb-4 text-[24px] font-semibold leading-[1.15] tracking-[-0.02em] text-foreground md:text-[28px]";
const CODE = "rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[14px] text-foreground";

export default function OpenSourcePage() {
  return (
    <>
      <section
        id="main-content"
        tabIndex={-1}
        className="container-x pt-32 md:pt-40 pb-6 focus:outline-hidden"
      >
        <Rise>
          <div className="flex flex-col gap-10 md:flex-row md:items-center md:justify-between">
            <div className="max-w-2xl">
              <p className="mb-5 text-[11px] font-mono uppercase tracking-[0.08em] text-accent-text">
                Open source
              </p>
              <h1 className="text-balance text-[40px] md:text-[58px] leading-[1.05] tracking-[-0.04em] font-semibold text-foreground">
                I cost you nothing.{" "}
                <span className="gradient-text">And how I&apos;m built is out in the open.</span>
              </h1>
              <p className="mt-6 text-[17px] leading-[1.7] text-secondary">
                PromptPrinter is free and open source. There is no paid plan and nothing you have to unlock later.
                Three ways lead to me, depending on how much you want to keep in your own hands.
              </p>
            </div>
            <AnimatedMascot
              state="helping"
              motion="float"
              size={160}
              className="hidden shrink-0 lg:block"
              alt="Finn the dolphin holding out a fin to you"
            />
          </div>
        </Rise>
      </section>

      <div className="container-x pb-24 md:pb-32">
        <div className="max-w-2xl divide-y divide-border">
          {/* Rise instead of FadeIn: on the phone this section stands in the first frame, and its paragraph is the largest element of the page. FadeIn delivers it with opacity 0, visible only after hydration. */}
          <Rise>
            <section aria-labelledby="in-the-browser" className="py-12">
              <div className={PROSE}>
                <h2 id="in-the-browser" className={H2}>
                  In the browser, right here
                </h2>
                <p>
                  In the browser, the first three prompts are on me, no key needed. After that you chat with your
                  own AI key: Anthropic, OpenAI, Gemini or any other provider that speaks OpenAI&apos;s interface. You
                  can get a Gemini key for free, and{" "}
                  <Link href="/docs/api-keys">Your own API keys</Link> shows you how. You then pay your provider
                  directly for using the model, and you pay me nothing.
                </p>
              </div>
              <div className="mt-2 flex flex-wrap gap-3">
                <Button asChild variant="primary">
                  <Link href="/signup">Start with Finn</Link>
                </Button>
              </div>
            </section>
          </Rise>

          <FadeIn>
            <section aria-labelledby="self-hosting" className={`py-12 ${PROSE}`}>
              <h2 id="self-hosting" className={H2}>
                On your own computer
              </h2>
              <p>
                You can also run me yourself, on your computer or your server. With{" "}
                <code className={CODE}>SELF_HOSTED=1</code> I run without the services of promptprinter.app, and
                through <code className={CODE}>LLM_BASE_URL</code> I talk to your own model, Ollama for example.
                Free prompts and your own key drop away then: every account chats through your model.
              </p>
              <p>For that you need Node, Docker for the database and a server for the model.</p>
              <Link href={SELF_HOSTING_DOC_PATH} className="font-medium">
                Read the guide in the help
              </Link>
            </section>
          </FadeIn>

          <FadeIn>
            <section aria-labelledby="in-the-terminal" className={`py-12 ${PROSE}`}>
              <h2 id="in-the-terminal" className={H2}>
                In the terminal, without an account
              </h2>
              <p>
                The terminal app needs no account when you start it with{" "}
                {/* Break only at spaces: after a hyphen the browser would otherwise split "--local". */}
                <code className={CODE}>
                  {cliStartCommand()} <span className="whitespace-nowrap">--local</span>
                </code>. Then it talks straight to Ollama or another server that speaks OpenAI&apos;s
                interface, and nothing goes through promptprinter.app.
              </p>
              <Link href="/terminal" className="font-medium">
                Go to the terminal app
              </Link>
            </section>
          </FadeIn>

          <FadeIn>
            <section aria-labelledby="licence" className="py-12">
              <div className={PROSE}>
                <h2 id="licence" className={H2}>
                  The code and the licence
                </h2>
                <p>
                  All of the code is on GitHub, under the{" "}
                  <a href={LICENSE_URL} target="_blank" rel="noopener">
                    MIT License
                  </a>
                  : you may use it, change it, run it yourself and pass it on. The name PromptPrinter, the logo
                  and my pictures are excluded. A fork may keep them while you try things out. Whoever publishes
                  one gives it a name and pictures of its own.
                </p>
              </div>
              <div className="mt-2 flex flex-wrap gap-3">
                <Button asChild variant="ghost">
                  <a href={REPO_URL} target="_blank" rel="noopener">
                    <GithubIcon className="h-4 w-4" aria-hidden />
                    View on GitHub
                  </a>
                </Button>
              </div>
            </section>
          </FadeIn>
        </div>
      </div>
    </>
  );
}
