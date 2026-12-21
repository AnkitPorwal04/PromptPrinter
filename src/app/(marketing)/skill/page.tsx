import type { Metadata } from "next";
import Link from "next/link";
import { Download } from "lucide-react";
import { FadeIn } from "@/shared/motion/fade-in";
import { AnimatedMascot } from "@/shared/brand/animated-mascot";
import { Button } from "@/shared/ui/button";
import { GithubIcon } from "@/shared/ui/github-icon";
import { PageHeader } from "@/features/marketing/components/page-header";
import { InstallSteps } from "@/features/marketing/components/step-list";
import {
  SKILL_CARDS,
  SKILL_INSTALL_STEPS,
  SKILL_SOURCE_URL,
  SKILL_VERSION,
  SKILL_ZIP_FILENAME,
  SKILL_ZIP_SHA256,
  SKILL_ZIP_URL,
} from "@/features/marketing/lib/skill-data";
import { pageMetadata } from "@/shared/lib/page-metadata";

export const metadata: Metadata = pageMetadata({
  title: "Skill /pp for Claude Code: finished work orders",
  description:
    "The /pp skill for Claude Code: it reads your project, writes a finished work order and waits for your yes. Free to download, MIT License.",
  path: "/skill",
});

// The page for the skill from skill/ in this repo. The "How to get it" box with the buttons and the three steps stands directly
// under the heading, the explanation after it; the skill's measurement stands in skill/README.md, not here. No build tools as a
// promise (CLAUDE.md): only Claude Code is named. No price on the page except "free": the skill costs nothing, like the app (/open-source).

export default function SkillPage() {
  return (
    <>
      <PageHeader
        headline={
          <>
            My rules for good work orders,{" "}
            <span className="text-accent-text">now for your coding agent too.</span>
          </>
        }
      />

      <div className="container-x pb-16 md:pb-20">
        <FadeIn>
          <section
            aria-labelledby="skill-download"
            className="mx-auto max-w-3xl rounded-2xl border border-accent/60 bg-accent/30 p-6 md:p-8"
          >
            <h2
              id="skill-download"
              className="text-balance text-[26px] font-semibold leading-[1.1] tracking-[-0.03em] text-foreground md:text-[32px]"
            >
              How to get it
            </h2>
            <p className="mt-2 text-[15px] text-foreground/75">
              Version {SKILL_VERSION}, free to use under the MIT License.
            </p>

            <div className="mt-5 flex flex-wrap gap-3">
              <Button asChild variant="primary">
                <a href={SKILL_ZIP_URL} download={SKILL_ZIP_FILENAME}>
                  <Download className="h-4 w-4" strokeWidth={1.8} aria-hidden />
                  Download ZIP
                </a>
              </Button>
              <Button asChild variant="ghost">
                <a href={SKILL_SOURCE_URL} target="_blank" rel="noopener">
                  <GithubIcon className="h-4 w-4" aria-hidden />
                  View on GitHub
                </a>
              </Button>
            </div>

            {/* The file's checksum that the button downloads: a fixed file of this page, not one that could shift. */}
            <details className="group mt-5 text-[14px] leading-[1.6] text-foreground/75">
              <summary className="cursor-pointer font-medium text-foreground/80 transition-colors hover:text-foreground">
                Compare the checksum (optional)
              </summary>
              <div className="mt-3">
                <p>
                  SHA-256 of <span className="break-all">{SKILL_ZIP_FILENAME}</span>:
                </p>
                <code
                  data-testid="skill-sha256"
                  className="mt-2 block break-all rounded-xl border border-border bg-surface-raised px-4 py-3 font-mono text-[13px] leading-[1.6] text-foreground"
                >
                  {SKILL_ZIP_SHA256}
                </code>
                <p className="mt-2">
                  Compare it before you unpack, on macOS and Linux with{" "}
                  <code className="break-all rounded border border-border bg-surface px-1.5 py-0.5 text-[13px] text-foreground">
                    shasum -a 256 {SKILL_ZIP_FILENAME}
                  </code>
                  , on Windows with{" "}
                  <code className="break-all rounded border border-border bg-surface px-1.5 py-0.5 text-[13px] text-foreground">
                    Get-FileHash {SKILL_ZIP_FILENAME}
                  </code>
                  . If the values don&apos;t match, don&apos;t run anything.
                </p>
              </div>
            </details>

            <InstallSteps steps={SKILL_INSTALL_STEPS} />
          </section>
        </FadeIn>
      </div>

      <section className="container-x pb-20 md:pb-28">
        <FadeIn>
          <p className="mx-auto max-w-2xl text-center text-[17px] leading-[1.7] text-secondary">
            You type <code className="rounded border border-border bg-surface px-1.5 py-0.5 text-[14px] text-foreground">/pp</code>{" "}
            and what should happen next. What your agent already knows and what is in your project turn into
            a work order that fits. No account and no server: nothing leaves your computer except what your
            agent sends to its own model anyway.
          </p>
        </FadeIn>

        <div className="mx-auto mt-12 grid max-w-4xl gap-4 md:grid-cols-3">
          {SKILL_CARDS.map((card, i) => (
            <FadeIn key={card.title} delay={i * 0.08}>
              <div className="card-surface h-full p-6">
                <AnimatedMascot state={card.mascot} motion={i === 1 ? "cheer" : "bob"} size={72} className="mb-3" alt="" />
                <h2 className="text-[17px] font-semibold text-foreground">{card.title}</h2>
                <p className="mt-2 text-[14.5px] leading-[1.6] text-secondary">{card.body}</p>
              </div>
            </FadeIn>
          ))}
        </div>
      </section>

      <section className="container-x pb-24 md:pb-32">
        <FadeIn>
          <div className="mx-auto flex max-w-3xl flex-col items-center gap-5 text-center">
            <AnimatedMascot state="welcoming" motion="float" size={96} alt="" />
            <h2 className="text-balance text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] text-foreground md:text-[32px]">
              Prefer the browser? There I ask you myself.
            </h2>
            <div className="flex flex-wrap justify-center gap-3">
              <Button asChild variant="primary">
                <Link href="/signup">Start with Finn</Link>
              </Button>
              <Button asChild variant="ghost">
                <Link href="/#features">How the chat works</Link>
              </Button>
            </div>
          </div>
        </FadeIn>
      </section>
    </>
  );
}
