"use client";

import { useRef } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { KeyRound, Laptop } from "lucide-react";
import { m, useInView, useReducedMotion } from "framer-motion";
import { FadeIn, StaggerChildren, StaggerItem } from "@/shared/motion/fade-in";
import { AnimatedMascot } from "@/shared/brand/animated-mascot";
import { Floaters, type FloaterSpec } from "@/shared/brand/floaters";
import { cn } from "@/shared/lib/utils";
import { intro, title, steps } from "@/features/marketing/lib/how-it-works-data";
import { REPO_URL, SELF_HOSTING_DOC_PATH } from "@/features/marketing/lib/open-source";

// GSAP (DrawSVG + MotionPath) lives entirely in this sibling chunk, loaded
// only client-side and only once the rail comes near the viewport (SPINE_MARGIN
// below), see how-it-works-spine.tsx for why ssr:false is safe here (purely
// decorative overlay, no content).
const HowItWorksSpine = dynamic(
  () => import("@/features/marketing/components/how-it-works-spine").then((mod) => mod.HowItWorksSpine),
  { ssr: false }
);

// GSAP loads only when the step bar comes within 600 px of the visible area, not when the landing page hydrates: there it costs
// download and main thread on a phone, exactly while the page should become usable. The line draws from "top 80%"
// (how-it-works-spine.tsx), 600 px of run-up is enough for it to stand already when it starts.
export const SPINE_MARGIN = "600px 0px";

/** Offset of the pulse per step in seconds, so the three nodes don't pulse in lockstep. */
export const PULSE_STAGGER_S = 0.45;

// In place of NoteMage's leaves (a forest motif that doesn't fit a dolphin's
// world), see shared/brand/floaters.tsx for the shared component.
const FLOATERS: FloaterSpec[] = [
  { kind: "star", top: "3%", left: "6%", size: 14, delay: 0, duration: 3.4 },
  { kind: "bubble", top: "9%", left: "91%", size: 18, delay: 0.5, duration: 4.6 },
  { kind: "star", top: "26%", left: "95%", size: 10, delay: 1.2, duration: 3 },
  { kind: "bubble", top: "45%", left: "3%", size: 15, delay: 0.2, duration: 4.2 },
  { kind: "star", top: "63%", left: "9%", size: 11, delay: 1.6, duration: 3.6 },
  { kind: "bubble", top: "79%", left: "92%", size: 22, delay: 0.8, duration: 5 },
  { kind: "star", top: "93%", left: "80%", size: 9, delay: 0.4, duration: 3.1 },
];

/** A step's glowing node, above the line. */
function StepNode({
  Icon,
  index,
  reduceMotion,
  nodeRef,
}: {
  Icon: (typeof steps)[number]["Icon"];
  index: number;
  reduceMotion: boolean | null;
  nodeRef: (node: HTMLDivElement | null) => void;
}) {
  return (
    // Pure decoration, so not in the tab order. Without its own tabIndex framer-motion sets one itself at `whileTap`, under
    // reduced-motion therefore only on the server: then server and browser deliver different HTML.
    <m.div
      ref={nodeRef}
      tabIndex={-1}
      whileHover={reduceMotion ? undefined : { scale: 1.14 }}
      whileTap={reduceMotion ? undefined : { scale: 1.05 }}
      transition={{ type: "spring", stiffness: 320, damping: 18 }}
      className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-accent/40 bg-surface-raised shadow-[0_0_0_1px_hsl(var(--accent)/0.12),0_0_22px_3px_hsl(var(--accent)/0.28)] md:h-12 md:w-12"
    >
      {/* Pulsing glow ring, a slow radar ping, staggered per step so the three nodes don't pulse in lockstep. Moved by CSS (`.finn-pulse` in app/globals.css), in the compositor instead of per frame in JavaScript. Always rendered and hidden by CSS under reduced-motion: that way server and browser deliver the same HTML, rendering it only without reduced motion would give React error #418. */}
      <span
        aria-hidden
        className="finn-pulse absolute inset-0 rounded-full bg-accent/25"
        style={{ animationDelay: `${index * PULSE_STAGGER_S}s` }}
      />
      <Icon className="relative z-10 h-5 w-5 text-accent-text" strokeWidth={1.8} />
    </m.div>
  );
}

export function HowItWorks() {
  const reduceMotion = useReducedMotion();

  const railRef = useRef<HTMLDivElement>(null);
  const nodeRefs = useRef<(HTMLDivElement | null)[]>([]);
  const spineNear = useInView(railRef, { once: true, margin: SPINE_MARGIN });

  return (
    // The navbar's "Features" lands here: this is where the product
    // explanation on the landing page starts.
    <section
      id="features"
      className="container-x relative scroll-mt-24 overflow-hidden pt-16 pb-24 md:pt-20 md:pb-32"
    >
      <Floaters items={FLOATERS} />

      <FadeIn>
        <div className="relative z-10 mb-14 flex flex-col gap-8 md:flex-row md:items-center md:justify-between">
          <div className="max-w-2xl">
            <h2 className="text-balance text-[36px] md:text-[48px] leading-[1.1] tracking-[-0.03em] font-semibold text-foreground">
              {title}
            </h2>
            <p className="mt-4 text-[17px] text-secondary max-w-xl">
              No forms, no jargon. You talk the way you always do, and I take care
              of the rest.
            </p>
            <p className="mt-3 max-w-xl text-[15px] leading-[1.65] text-secondary">{intro}</p>
          </div>
          {/* The dolphin guides you through the process. */}
          <AnimatedMascot
            state="building"
            motion="bob"
            size={200}
            className="mx-auto shrink-0 md:mx-0"
            alt="Finn the dolphin walking you through the three steps"
          />
        </div>
      </FadeIn>

      {/* A vertical step rail, a sequence, not three parallel cards. One
          continuous spine threads every node (see how-it-works-spine.tsx),
          drawn progressively as the section scrolls into view. */}
      <div ref={railRef} className="relative z-10 mx-auto max-w-3xl">
        {spineNear && (
          <HowItWorksSpine railRef={railRef} nodeRefs={nodeRefs} reduceMotion={Boolean(reduceMotion)} />
        )}

        <StaggerChildren>
          {steps.map(({ n, Icon, title, body, chat }, i) => {
            const last = i === steps.length - 1;
            return (
              <StaggerItem key={n}>
                <div className={cn("flex gap-5 md:gap-6", !last && "pb-8 md:pb-10")}>
                  {/* Rail: glowing icon node, positioned above the spine. */}
                  <div className="flex flex-col items-center">
                    <StepNode
                      Icon={Icon}
                      index={i}
                      reduceMotion={reduceMotion}
                      nodeRef={(node) => {
                        nodeRefs.current[i] = node;
                      }}
                    />
                  </div>

                  {/* Content card, lifts and glows a little brighter on hover. */}
                  <m.div
                    whileHover={reduceMotion ? undefined : { y: -4 }}
                    transition={{ type: "spring", stiffness: 300, damping: 24 }}
                    className="flex-1 rounded-2xl border border-border bg-surface-raised p-5 shadow-card transition-shadow duration-300 hover:border-accent/40 hover:shadow-elevated md:p-6"
                  >
                    <div className="mb-1.5 font-mono text-[11px] tracking-[0.12em] text-tertiary">
                      Step {n}
                    </div>
                    <h3 className="mb-2 text-[18px] font-semibold tracking-tight text-foreground">
                      {title}
                    </h3>
                    <p className="max-w-xl text-[14.5px] leading-[1.6] text-secondary">{body}</p>

                    {/* Step 2 shows the real conversational feel, same baby-blue
                        user bubble as the app. */}
                    {chat && (
                      <div className="mt-4 space-y-2.5">
                        <div className="max-w-[88%] rounded-2xl rounded-bl-sm border border-border bg-surface px-3.5 py-2 text-[12.5px] leading-relaxed text-foreground/70">
                          Who is the text for, and how long can it be?
                        </div>
                        <div className="ml-auto max-w-[88%] rounded-2xl rounded-br-sm border border-accent/30 bg-accent-subtle px-3.5 py-2 text-[12.5px] leading-relaxed text-foreground">
                          For my boss, half a page.
                        </div>
                      </div>
                    )}
                  </m.div>
                </div>
              </StaggerItem>
            );
          })}
        </StaggerChildren>
      </div>

      {/* Deliberately no fourth step: the three steps are the promise, the key is the one-time setup after the three free prompts. Said honestly before anyone is surprised by it in the chat. The second paragraph names the third way to a model: running PromptPrinter yourself, with a free model on your own machine. It belongs with the key because it answers the same question (what do I talk to?), so it sits in the same card instead of its own. */}
      <FadeIn>
        <div className="relative z-10 mx-auto mt-10 max-w-3xl space-y-3 rounded-2xl border border-dashed border-border px-5 py-4 md:px-6">
          <div className="flex items-start gap-3 md:gap-4">
            <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-accent-text" strokeWidth={1.8} aria-hidden />
            <p className="text-[14.5px] leading-[1.6] text-secondary">
              <span className="font-medium text-foreground">Good to know:</span> Your first three
              prompts are on me, no key needed. After that you need an AI key, a kind of access code
              for an AI. The easiest is the free one from Google, and in the chat I walk you there
              step by step.{" "}
              <Link href="/docs/api-keys" className="text-accent-text underline underline-offset-2">
                More about keys
              </Link>
            </p>
          </div>
          <div className="flex items-start gap-3 md:gap-4">
            <Laptop className="mt-0.5 h-5 w-5 shrink-0 text-accent-text" strokeWidth={1.8} aria-hidden />
            <p className="text-[14.5px] leading-[1.6] text-secondary">
              <span className="font-medium text-foreground">No key at all:</span> I&apos;m open
              source, all of my code is on{" "}
              <a
                href={REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-accent-text underline underline-offset-2"
              >
                GitHub
              </a>
              . Get it and run me with a free model on your own computer, and everything stays
              with you.{" "}
              <Link href={SELF_HOSTING_DOC_PATH} className="text-accent-text underline underline-offset-2">
                Here&apos;s how
              </Link>
            </p>
          </div>
        </div>
      </FadeIn>
    </section>
  );
}
