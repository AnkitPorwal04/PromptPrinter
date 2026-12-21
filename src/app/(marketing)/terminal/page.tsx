import type { Metadata } from "next";
import Link from "next/link";
import { FadeIn } from "@/shared/motion/fade-in";
import { AnimatedMascot } from "@/shared/brand/animated-mascot";
import { Button } from "@/shared/ui/button";
import { GithubIcon } from "@/shared/ui/github-icon";
import { PageHeader } from "@/features/marketing/components/page-header";
import { InstallSteps } from "@/features/marketing/components/step-list";
import { TerminalWindow } from "@/features/marketing/components/terminal-window";
import {
  CLI_COMMANDS,
  CLI_NODE_MIN,
  CLI_SOURCE_URL,
  NPM_PUBLISHED,
  cliInstallSteps,
  cliLocalSteps,
  cliStartCommand,
} from "@/features/marketing/lib/terminal-data";
import { SELF_HOSTING_DOC_PATH } from "@/features/marketing/lib/open-source";
import { pageMetadata } from "@/shared/lib/page-metadata";

export const metadata: Metadata = pageMetadata({
  title: "PromptPrinter in the terminal: Finn as a CLI",
  description:
    "Finn in the terminal: /pp and your idea, one quick question, then a finished prompt. With your PromptPrinter account, or without an account on a free model through Ollama.",
  path: "/terminal",
});

// The page of the terminal app from cli/ in this repo, "CLI" in the header (/cli itself is the confirmation page of the device
// sign-in). Built like /skill: first the "How to get it" box, below it the way without an account (`--local`), then the
// explanation. The commands stand in features/marketing/lib/terminal-data.ts; as long as NPM_PUBLISHED is false, the page shows
// the way from source. Only Claude Code and Codex are named, because /an hands over to them.

/** Flags, the environment variable and addresses in running text as code that doesn't break at the hyphen. */
const INLINE_CODE = /(--[a-z][a-z-]*|PROMPTPRINTER_API_KEY|https?:\/\/[^\s,]+?(?=[.,]?(?:\s|$)))/;

function withInlineCode(text: string) {
  return text.split(INLINE_CODE).map((part, i) =>
    i % 2 === 1 ? (
      <code
        key={i}
        className="whitespace-nowrap rounded border border-border bg-surface px-1 py-0.5 text-[13px] text-foreground"
      >
        {part}
      </code>
    ) : (
      part
    )
  );
}

export default function TerminalPage() {
  const steps = cliInstallSteps();
  const localSteps = cliLocalSteps();
  return (
    <>
      <PageHeader
        headline={
          <>
            I&apos;m in the terminal too,{" "}
            <span className="text-accent-text">with your account or without one.</span>
          </>
        }
      />

      <div className="container-x pb-16 md:pb-20">
        <FadeIn>
          <section
            aria-labelledby="cli-install"
            className="mx-auto max-w-3xl rounded-2xl border border-accent/60 bg-accent/30 p-6 md:p-8"
          >
            <h2
              id="cli-install"
              className="text-balance text-[26px] font-semibold leading-[1.1] tracking-[-0.03em] text-foreground md:text-[32px]"
            >
              How to get it
            </h2>
            <p className="mt-2 text-[15px] text-foreground/75">
              {NPM_PUBLISHED
                ? `The package is called promptprinter, free to use under the MIT License. Node ${CLI_NODE_MIN} or newer.`
                : "Not on npm yet. A package called promptprinter that you find there is not mine."}
            </p>

            <div className="mt-5 flex flex-wrap gap-3">
              <Button asChild variant="ghost">
                <a href={CLI_SOURCE_URL} target="_blank" rel="noopener">
                  <GithubIcon className="h-4 w-4" aria-hidden />
                  View on GitHub
                </a>
              </Button>
            </div>

            <InstallSteps steps={steps} />
          </section>
        </FadeIn>
      </div>

      {/* The way without an account (--local): a section of its own below the box, because step 1 there (getting the program) applies to both ways and only start and model differ. */}
      <section aria-labelledby="cli-local" className="container-x pb-16 md:pb-20">
        <FadeIn>
          <div className="mx-auto max-w-3xl rounded-2xl border border-border bg-surface-raised p-6 md:p-8">
            <h2
              id="cli-local"
              className="text-balance text-[24px] font-semibold leading-[1.15] tracking-[-0.02em] text-foreground md:text-[28px]"
            >
              Without an account, with a free model
            </h2>
            <p className="mt-3 text-[15px] leading-[1.65] text-secondary">
              Mit <code className="rounded border border-border bg-surface px-1.5 py-0.5 text-[14px] text-foreground">--local</code>{" "}
              you don&apos;t need an account with me. I then run on a model on your own computer, and what you
              type only goes to the server you choose, not to PromptPrinter. How good the prompts get depends on
              the model. The MCP server needs an account.
            </p>

            <InstallSteps steps={localSteps} tone="plain" formatBody={withInlineCode} />

            <p className="mt-6 text-[14.5px] leading-[1.6] text-secondary">
              Rather have the whole app in your browser, on your own computer?{" "}
              <Link href={SELF_HOSTING_DOC_PATH} className="text-accent-text underline underline-offset-2">
                Run it yourself
              </Link>
            </p>
          </div>
        </FadeIn>
      </section>

      <section aria-labelledby="cli-flow" className="container-x pb-20 md:pb-28">
        <div className="mx-auto grid max-w-5xl items-start gap-10 md:grid-cols-[1fr_1.15fr] md:gap-14 [&>*]:min-w-0">
          <FadeIn>
            <AnimatedMascot state="listening" motion="nod" size={88} alt="" className="mb-4" />
            <h2
              id="cli-flow"
              className="text-balance text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] text-foreground md:text-[32px]"
            >
              Like in the browser, just without a window in between.
            </h2>
            <p className="mt-4 text-[16px] leading-[1.7] text-secondary">
              You write what you have in mind. I ask once, briefly, what matters for the task, and then your
              prompt is in the box. With an account it&apos;s the same as in the browser, and your AI key stays in
              the settings: the terminal never sees it.
            </p>
            <p className="mt-4 text-[16px] leading-[1.7] text-secondary">
              If you work with a coding agent, <code className="rounded border border-border bg-surface px-1.5 py-0.5 text-[14px] text-foreground">/an claude</code> or{" "}
              <code className="rounded border border-border bg-surface px-1.5 py-0.5 text-[14px] text-foreground">/an codex</code> hands the
              finished prompt straight to Claude Code or Codex.
            </p>
          </FadeIn>
          <FadeIn delay={0.08}>
            <TerminalWindow
              title="promptprinter"
              lines={[
                { kind: "shell", text: cliStartCommand() },
                { kind: "input", text: "/pp An invitation to our club's summer party" },
                { kind: "finn", text: "Two quick questions: who reads it, and how casual can it sound?" },
                { kind: "input", text: "Members and their families, casual is fine" },
                { kind: "finn", text: "Here is your prompt." },
                {
                  kind: "box",
                  title: "Prompt",
                  lines: [
                    "Write an invitation to our club's",
                    "summer party. It is meant for members",
                    "and their families …",
                  ],
                },
                { kind: "hint", text: "/copy copy   /save save   /an claude or codex   /pp new prompt" },
              ]}
            />
          </FadeIn>
        </div>

        <FadeIn>
          <div className="mx-auto mt-16 max-w-3xl">
            <h2 className="text-[20px] font-semibold tracking-[-0.01em] text-foreground">What you type in the program</h2>
            <dl className="mt-4 divide-y divide-border border-y border-border">
              {CLI_COMMANDS.map((c) => (
                <div key={c.command} className="grid gap-1 py-3.5 sm:grid-cols-[13rem_1fr] sm:gap-6">
                  <dt>
                    <code className="font-mono text-[14px] text-accent-text">{c.command}</code>
                  </dt>
                  <dd className="text-[15px] leading-[1.6] text-secondary">{c.body}</dd>
                </div>
              ))}
            </dl>
          </div>
        </FadeIn>
      </section>

      <section className="container-x pb-24 md:pb-32">
        <FadeIn>
          <div className="mx-auto flex max-w-3xl flex-col items-center gap-5 text-center">
            <AnimatedMascot state="building" motion="bob" size={96} alt="" />
            <h2 className="text-balance text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] text-foreground md:text-[32px]">
              Want your agent to ask me itself? That&apos;s what MCP is for.
            </h2>
            <div className="flex flex-wrap justify-center gap-3">
              <Button asChild variant="primary">
                <Link href="/mcp">Go to the MCP server</Link>
              </Button>
              <Button asChild variant="ghost">
                <Link href="/signup">Create account</Link>
              </Button>
            </div>
          </div>
        </FadeIn>
      </section>
    </>
  );
}
