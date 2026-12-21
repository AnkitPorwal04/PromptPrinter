import type { Metadata } from "next";
import Link from "next/link";
import { FadeIn } from "@/shared/motion/fade-in";
import { AnimatedMascot } from "@/shared/brand/animated-mascot";
import { Button } from "@/shared/ui/button";
import { GithubIcon } from "@/shared/ui/github-icon";
import { PageHeader } from "@/features/marketing/components/page-header";
import { Step, StepBody, StepCode, StepList } from "@/features/marketing/components/step-list";
import { TerminalWindow } from "@/features/marketing/components/terminal-window";
import {
  CLI_PATH_PLACEHOLDER,
  CLI_SOURCE_URL,
  MCP_TOOLS,
  NPM_PUBLISHED,
  cliStartCommand,
  mcpSetup,
} from "@/features/marketing/lib/terminal-data";
import { pageMetadata } from "@/shared/lib/page-metadata";

export const metadata: Metadata = pageMetadata({
  title: "PromptPrinter as an MCP server for your agent",
  description:
    "PromptPrinter's MCP server: your agent gets a finished prompt from Finn, or one you saved. Setup for Claude Code and Claude Desktop.",
  path: "/mcp",
});

// The MCP server of the terminal app (`promptprinter mcp`, stdio, cli/ in this repo). Built like /skill and /terminal. The commands
// stand in features/marketing/lib/terminal-data.ts and switch with NPM_PUBLISHED from the setup from source to npx. Claude Code and
// Claude Desktop are named because the setup stands here for exactly these two.

const inlineCode = "rounded border border-border bg-surface px-1.5 py-0.5 text-[13px] text-foreground";

export default function McpPage() {
  const setup = mcpSetup();
  return (
    <>
      <PageHeader
        headline={
          <>
            Your agent can ask me directly,{" "}
            <span className="text-accent-text">through MCP.</span>
          </>
        }
      />

      <div className="container-x pb-16 md:pb-20">
        <FadeIn>
          <section
            aria-labelledby="mcp-setup"
            className="mx-auto max-w-3xl rounded-2xl border border-accent/60 bg-accent/30 p-6 md:p-8"
          >
            <h2
              id="mcp-setup"
              className="text-balance text-[26px] font-semibold leading-[1.1] tracking-[-0.03em] text-foreground md:text-[32px]"
            >
              How to set it up
            </h2>
            <p className="mt-2 text-[15px] text-foreground/75">
              The server is part of the terminal app. Start it once and sign in, after that it needs no
              password and no key.
            </p>

            <div className="mt-5 flex flex-wrap gap-3">
              <Button asChild variant="primary">
                <Link href="/terminal">Get the terminal app first</Link>
              </Button>
              <Button asChild variant="ghost">
                <a href={CLI_SOURCE_URL} target="_blank" rel="noopener">
                  <GithubIcon className="h-4 w-4" aria-hidden />
                  View on GitHub
                </a>
              </Button>
            </div>

            <StepList>
              <Step n={1} title="Sign in once">
                <StepBody>
                  {NPM_PUBLISHED
                    ? "Start the terminal app and confirm the code in your browser."
                    : "Get the terminal app from GitHub, start it in the cloned folder and confirm the code in your browser."}
                </StepBody>
                <StepCode>{cliStartCommand()}</StepCode>
              </Step>
              <Step n={2} title="In Claude Code">
                <StepBody>
                  One command in the terminal{NPM_PUBLISHED ? "." : ","}
                  {!NPM_PUBLISHED && (
                    <>
                      {" "}
                      replace <code className={inlineCode}>{CLI_PATH_PLACEHOLDER}</code> with the folder you cloned
                      into.
                    </>
                  )}
                </StepBody>
                <StepCode>{setup.claudeCode}</StepCode>
              </Step>
              <Step n={3} title="In Claude Desktop">
                <StepBody>
                  In Settings, under Developer, open the configuration and add the entry, then restart Claude
                  Desktop.
                </StepBody>
                <StepCode>{setup.claudeDesktop}</StepCode>
              </Step>
            </StepList>
          </section>
        </FadeIn>
      </div>

      <section aria-labelledby="mcp-tools" className="container-x pb-20 md:pb-28">
        <div className="mx-auto grid max-w-5xl items-start gap-10 md:grid-cols-[1fr_1.15fr] md:gap-14 [&>*]:min-w-0">
          <FadeIn>
            <AnimatedMascot state="researching" motion="think" size={88} alt="" className="mb-4" />
            <h2
              id="mcp-tools"
              className="text-balance text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] text-foreground md:text-[32px]"
            >
              Three tools, that&apos;s all your agent needs.
            </h2>
            <p className="mt-4 text-[16px] leading-[1.7] text-secondary">
              Your agent tells me what it&apos;s about to do and gets back a prompt that fits the task. Or it
              fetches one you already saved. It all runs through your account, with the same rules as in the
              browser.
            </p>
            <dl className="mt-6 divide-y divide-border border-y border-border">
              {MCP_TOOLS.map((t) => (
                <div key={t.name} className="py-3.5">
                  <dt>
                    <code className="font-mono text-[14px] text-accent-text">{t.name}</code>
                  </dt>
                  <dd className="mt-1 text-[15px] leading-[1.6] text-secondary">{t.body}</dd>
                </div>
              ))}
            </dl>
          </FadeIn>
          <FadeIn delay={0.08}>
            <TerminalWindow
              title="claude"
              lines={[
                { kind: "input", text: "Get a prompt from PromptPrinter for a login lockout after five failed attempts" },
                { kind: "tool", text: "● promptprinter · create_prompt" },
                {
                  kind: "box",
                  title: "Prompt",
                  lines: [
                    "Build a lockout for sign-in: after",
                    "five failed attempts in 15 minutes,",
                    "the account is locked for a while …",
                  ],
                },
                { kind: "hint", text: "The agent reads the prompt and keeps working with it." },
              ]}
            />
          </FadeIn>
        </div>
      </section>

      <section className="container-x pb-24 md:pb-32">
        <FadeIn>
          <div className="mx-auto flex max-w-3xl flex-col items-center gap-5 text-center">
            <AnimatedMascot state="helping" motion="float" size={96} alt="" />
            <h2 className="text-balance text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] text-foreground md:text-[32px]">
              No account yet? Create one and off you go.
            </h2>
            <div className="flex flex-wrap justify-center gap-3">
              <Button asChild variant="primary">
                <Link href="/signup">Create account</Link>
              </Button>
              <Button asChild variant="ghost">
                <Link href="/skill">Rather the /pp skill</Link>
              </Button>
            </div>
          </div>
        </FadeIn>
      </section>
    </>
  );
}
