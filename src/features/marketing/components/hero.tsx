"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, m, useInView, useReducedMotion } from "framer-motion";
import { ArrowRight, Check, Copy, CornerDownLeft } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { AnimatedMascot } from "@/shared/brand/animated-mascot";
import type { MascotState } from "@/shared/brand/mascot-states";
import { Floaters, type FloaterSpec } from "@/shared/brand/floaters";
import { cn } from "@/shared/lib/utils";

// Spread across the whole hero, top to bottom, so both the intro mascot and
// the demo card below feel like they share the same drifting water.
const HERO_FLOATERS: FloaterSpec[] = [
  { kind: "star", top: "4%", left: "10%", size: 15, delay: 0, duration: 3.5 },
  { kind: "bubble", top: "8%", left: "88%", size: 20, delay: 0.6, duration: 4.8 },
  { kind: "star", top: "22%", left: "94%", size: 10, delay: 1.3, duration: 3.1 },
  { kind: "bubble", top: "38%", left: "4%", size: 16, delay: 0.3, duration: 4.4 },
  { kind: "star", top: "55%", left: "3%", size: 11, delay: 1.7, duration: 3.7 },
  { kind: "bubble", top: "68%", left: "95%", size: 24, delay: 0.9, duration: 5.2 },
  { kind: "star", top: "82%", left: "8%", size: 9, delay: 0.5, duration: 3.2 },
  { kind: "bubble", top: "92%", left: "90%", size: 17, delay: 1.1, duration: 4.6 },
];

export function Hero() {
  return (
    <section
      id="main-content"
      tabIndex={-1}
      className="relative overflow-hidden pt-36 md:pt-36 pb-20 md:pb-32 focus:outline-hidden"
    >
      {/* Subtle grid backdrop, restrained, IDE-like. No glow. */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[600px] -z-10 grid-bg opacity-50" />
      <Floaters items={HERO_FLOATERS} />

      <div className="container-x relative z-10">
        {/* Finn is here and talking to you, the first guide on the page, not a
            logo in the corner. Asymmetric on purpose: he stands beside his words. */}
        <div className="flex flex-col items-center gap-6 text-center md:flex-row md:items-center md:gap-16 md:text-left">
          {/* Plain wrapper (not the motion.div itself), so Finn's own entrance
              scale/x animation never distorts the bubble absolutely positioned
              against it below. */}
          <div className="relative shrink-0">
            <m.div
              initial={{ opacity: 0, x: -16, scale: 0.92 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
            >
              <AnimatedMascot
                state="welcoming"
                motion="bob"
                size={184}
                sizes="(min-width: 768px) 184px, 132px"
                priority
                className="[&_img]:h-[132px] [&_img]:w-[132px] md:[&_img]:h-[184px] md:[&_img]:w-[184px]"
              />
            </m.div>

            {/* Both balloons are anchored to THIS wrapper (Finn's own box),
                never independently centered by the outer flex row. Two
                differently-sized elements centered by the same flex/text-center
                rule don't reliably share a true center (measured ~85px off in
                practice), anchoring both to Finn's actual rendered position is
                what actually keeps the tail landing on him at any width.
                Desktop floats diagonally above-right of his head; mobile hangs
                centered directly below, tail pointing straight up at him. */}
            <BubbleDesktop />
            <BubbleMobile />
          </div>

          <div className="max-w-2xl">
            {/* Headline and subline rise by CSS (.enter-rise), not by framer-motion: with `opacity: 0` in the HTML the page's two largest text blocks would stay invisible until the JavaScript ran. Finn, the buttons and the demo still fade in, they are not what one waits for. */}
            <h1 className="enter-rise text-balance text-[32px] md:text-[54px] leading-[1.08] md:leading-[1.05] tracking-[-0.04em] font-semibold text-foreground">
              Tell me what you need.{" "}
              <span className="text-accent-text">I&apos;ll write the prompt.</span>
            </h1>

            <p
              className="enter-rise mt-4 text-balance text-[18px] md:text-[21px] leading-normal md:leading-[1.55] text-secondary"
              style={{ animationDelay: "0.1s" }}
            >
              A document, a website, a database or a security review: I ask
              what&apos;s missing, briefly, and give you the finished prompt for
              any AI.
            </p>

        <m.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 0.4, ease: [0.16, 1, 0.3, 1] }}
          className="mt-6 flex flex-col items-center gap-3 sm:flex-row sm:justify-center md:justify-start"
        >
          <Button asChild size="lg" variant="primary">
            <Link href="/signup">
              Start with Finn
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
          <Button asChild size="lg" variant="ghost">
            <Link href="#product">Take a look first</Link>
          </Button>
        </m.div>
          </div>
        </div>

        {/* Hero demo: one idea walking the whole journey, live. */}
        <m.div
          initial={{ opacity: 0, y: 32 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 1, delay: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="mx-auto mt-16 w-full max-w-4xl"
        >
          <HeroDemo />
        </m.div>
      </div>
    </section>
  );
}

// ── Speech balloon ─────────────────────────────────────────────────────────
// An asymmetric, slightly irregular oval via uneven per-corner border-radius
// (a hand-drawn "blob", not a rounded rectangle) plus a small rotation, so it
// reads as a cartoon balloon rather than a chat/notification box. A perfectly
// symmetric oval would still look CAD-drawn, the unevenness is the point.

function BubbleDesktop() {
  return (
    <m.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, delay: 0.15, ease: [0.16, 1, 0.3, 1] }}
      className="absolute -top-24 left-[20%] z-20 hidden w-[145px] md:block"
    >
      {/* The tilt lives on this plain inner div, not the motion.div above:
          framer-motion owns the `transform` CSS property for its own
          animate/initial (opacity/y here), and a Tailwind transform utility
          (rotate/translate) on the SAME element gets silently overwritten by
          it. Splitting "entrance animation" from "static tilt" onto two
          elements is what makes both actually apply. */}
      <div className="relative -rotate-2 text-left">
        {/* Tail is the thing that reaches down toward Finn's head, the body
            above stays clear of his face entirely (a bubble sitting low
            enough to cover his eyes reads as "in the way", not "talking"). */}
        <svg
          aria-hidden
          viewBox="0 0 30 40"
          className="absolute -bottom-4 left-5 z-0 h-7 w-6"
          fill="none"
        >
          <path
            d="M23 3 C 12 10, 4 22, 2 38 C 1 24, 3 10, 10 1 Z"
            fill="hsl(var(--surface))"
            stroke="hsl(var(--border))"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        </svg>
        <div
          className="relative z-10 border-[1.5px] border-border bg-surface px-4 py-3 shadow-card"
          style={{ borderRadius: "44% 56% 42% 58% / 60% 44% 62% 40%" }}
        >
          <p className="text-[13.5px] leading-snug text-foreground/90">
            Good to see you. I&apos;m{" "}
            <span className="font-semibold text-foreground">Finn</span>, your prompt buddy.
          </p>
        </div>
      </div>
    </m.div>
  );
}

function BubbleMobile() {
  return (
    <m.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, delay: 0.15, ease: [0.16, 1, 0.3, 1] }}
      className="absolute -top-14 left-1/2 z-20 w-56 md:hidden"
    >
      {/* Centering (-translate-x-1/2) and tilt live on this plain inner div,
          not the motion.div above, see BubbleDesktop's comment: framer-motion
          owns `transform` for its own animation and would silently drop a
          Tailwind transform utility placed on the same element. */}
      <div className="relative -translate-x-1/2 rotate-1 text-left">
        {/* Tail reaches down toward Finn's head, the body above stays clear
            of his face (a bubble covering his eyes reads as "in the way",
            not "talking"). */}
        <svg
          aria-hidden
          viewBox="0 0 34 40"
          className="absolute -bottom-4 left-1/2 z-0 h-7 w-7 -translate-x-1/2"
          fill="none"
        >
          <path
            d="M6 2 C 14 10, 22 22, 26 38 C 18 32, 8 24, 2 8 Z"
            fill="hsl(var(--surface))"
            stroke="hsl(var(--border))"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </svg>
        <div
          className="relative z-10 border-[1.5px] border-border bg-surface px-4 py-3 shadow-card"
          style={{ borderRadius: "42% 58% 40% 60% / 58% 42% 64% 46%" }}
        >
          <p className="text-[13.5px] leading-snug text-foreground/90">
            Good to see you. I&apos;m{" "}
            <span className="font-semibold text-foreground">Finn</span>, your prompt buddy.
          </p>
        </div>
      </div>
    </m.div>
  );
}

// ── Demo data ──────────────────────────────────────────────────────────────

type StageKey = "idea" | "clarify" | "prompt";
const STAGES: { key: StageKey; label: string }[] = [
  { key: "idea", label: "Idea" },
  { key: "clarify", label: "Question" },
  { key: "prompt", label: "Prompt" },
];

// Each demo is a real, plain-language request from a different corner (a
// security check, a letter, a database) to show that the task can be anything.
// It walks through what actually happens: Finn asks only what this specific
// task needs clarifying (here, one thing each), then delivers the finished,
// paste-ready prompt. This mirrors src/server/system-prompt.ts
// (a bundled question covering only what applies, not a fixed checklist),
// not an invented pipeline.
const DEMOS = [
  {
    idea: "Security review for my web app",
    question: "Should I check only the code, or the login and database too?",
    answer: "Mainly the login and the database.",
    prompt: [
      "Role: experienced security reviewer.",
      "Check my web app for vulnerabilities,",
      "focusing on the login and the database.",
      "Rank every finding by risk and",
      "suggest a concrete fix.",
      "Whatever you can't check, say so",
      "openly instead of guessing.",
    ],
  },
  {
    idea: "Application for an internship",
    question: "Which strength should stand out, and how formal should it sound?",
    answer: "I learn fast. Direct rather than stiff.",
    prompt: [
      "Role: career adviser, precise and honest.",
      "Write a cover letter for a developer",
      "internship, one page at most.",
      "Tone: direct, not stiff.",
      "Strength to stand out: learns fast.",
      "No clichés, no invented achievements.",
    ],
  },
  {
    idea: "Database for a sports club",
    question: "Is it just members and fees, or training times too?",
    answer: "Members, fees and training times.",
    prompt: [
      "Role: experienced database architect.",
      "Design the database for a sports club:",
      "members, fees and training times.",
      "List tables, keys and relationships",
      "and briefly explain why you chose them.",
      "Use PostgreSQL.",
    ],
  },
];

const NARRATION: Record<StageKey, { state: MascotState; line: string }> = {
  idea: { state: "curious", line: "Tell me what you need …" },
  clarify: { state: "listening", line: "Just one quick question, so it really fits …" },
  prompt: { state: "delivering", line: "Done, copy it right away …" },
};

// ── Demo component ─────────────────────────────────────────────────────────

function HeroDemo() {
  const reduce = useReducedMotion() ?? false;
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { margin: "-80px" });

  const [demoIndex, setDemoIndex] = useState(0);
  const [stage, setStage] = useState(0); // 0..2
  const [typed, setTyped] = useState(0); // chars of idea
  const [clarifyRevealed, setClarifyRevealed] = useState(0); // 0 none, 1 question, 2 +answer
  const [promptRevealed, setPromptRevealed] = useState(0); // lines of the prompt
  const [copied, setCopied] = useState(false);

  const demo = DEMOS[demoIndex];
  const stageKey = STAGES[stage].key;

  // One scripted cycle: type the idea → Finn asks, the user answers → the
  // finished prompt reveals line by line → auto-"copied" → hold → next idea.
  // Pauses off-screen; reduced motion shows the finished, copied prompt, no
  // loop.
  useEffect(() => {
    if (reduce) {
      setStage(2);
      setTyped(DEMOS[demoIndex].idea.length);
      setClarifyRevealed(2);
      setPromptRevealed(DEMOS[demoIndex].prompt.length);
      setCopied(true);
      return;
    }
    if (!inView) return;

    const timers: ReturnType<typeof setTimeout>[] = [];
    const at = (ms: number, fn: () => void) => timers.push(setTimeout(fn, ms));
    const current = DEMOS[demoIndex];

    setStage(0);
    setTyped(0);
    setClarifyRevealed(0);
    setPromptRevealed(0);
    setCopied(false);

    // Stage 1, Idea: type it out.
    for (let i = 1; i <= current.idea.length; i++) at(i * 45, () => setTyped(i));
    let t = current.idea.length * 45 + 700;

    // Stage 2, follow-up question: Finn asks, then the user answers.
    at(t, () => setStage(1));
    at(t + 500, () => setClarifyRevealed(1));
    at(t + 1500, () => setClarifyRevealed(2));
    t += 2400;

    // Stage 3, Prompt: reveal it line by line, then "copy" it.
    at(t, () => setStage(2));
    for (let i = 1; i <= current.prompt.length; i++) at(t + i * 260, () => setPromptRevealed(i));
    t += current.prompt.length * 260 + 500;
    at(t, () => setCopied(true));

    // Hold the copied state, then move to the next idea.
    at(t + 2600, () => setDemoIndex((n) => (n + 1) % DEMOS.length));

    return () => timers.forEach(clearTimeout);
  }, [demoIndex, inView, reduce]);

  return (
    <div ref={ref} className="relative gradient-border rounded-2xl">
      <div className="relative rounded-2xl glass-strong p-1.5 shadow-elevated">
        {/* Window chrome */}
        <div className="flex items-center justify-between px-4 py-2 border-b border-border">
          <div className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-surface" />
            <span className="h-2.5 w-2.5 rounded-full bg-surface" />
            <span className="h-2.5 w-2.5 rounded-full bg-surface" />
          </div>
          <span className="font-mono text-[11px]">
            {copied ? (
              <span className="inline-flex items-center gap-1.5 text-accent-text">
                <Check className="h-3 w-3" strokeWidth={2.4} />
                copied
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-tertiary">
                <span className="h-1.5 w-1.5 rounded-full bg-accent animate-pulse" />
                Step {stage + 1}/3
              </span>
            )}
          </span>
        </div>

        {/* Active stepper, the real journey, visibly progressing. */}
        <div className="flex items-center gap-1.5 px-4 md:px-6 pt-4">
          {STAGES.map((s, i) => {
            const done = i < stage || (i === stage && copied && i === STAGES.length - 1);
            const active = i === stage;
            return (
              <div key={s.key} className="flex flex-1 items-center gap-1.5">
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] font-mono transition-colors duration-300",
                      done
                        ? "border-accent/40 bg-accent text-accent-foreground"
                        : active
                          ? "border-accent/50 bg-accent-subtle text-accent-text"
                          : "border-border bg-surface text-tertiary"
                    )}
                  >
                    {done ? <Check className="h-3 w-3" strokeWidth={3} /> : i + 1}
                  </span>
                  <span
                    className={cn(
                      "text-[12px] md:text-[13px] font-medium transition-colors duration-300",
                      active || done ? "text-foreground" : "text-tertiary"
                    )}
                  >
                    {s.label}
                  </span>
                </div>
                {i < STAGES.length - 1 && (
                  <span className="relative mx-1 h-px flex-1 bg-border">
                    <span
                      className={cn(
                        "absolute inset-0 origin-left bg-accent transition-transform duration-500",
                        i < stage ? "scale-x-100" : "scale-x-0"
                      )}
                    />
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {/* Body */}
        <div className="p-5 md:p-7 text-left">
          {/* Finn narrates the current stage, reacts as the work happens. */}
          <div className="mb-5 flex items-center gap-3">
            <AnimatedMascot
              state={NARRATION[stageKey].state}
              size={52}
              className="shrink-0"
              alt="Finn working on your idea"
            />
            <div className="relative rounded-2xl rounded-bl-sm border border-border bg-surface px-3.5 py-2 text-[13px] leading-snug text-foreground/80">
              <AnimatePresence mode="wait" initial={false}>
                <m.span
                  key={stageKey}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.2 }}
                  className="block"
                >
                  {NARRATION[stageKey].line}
                </m.span>
              </AnimatePresence>
            </div>
          </div>

          {/* The idea stays pinned at the top, it's the thread through every stage. */}
          <div className="font-mono text-[10px] uppercase tracking-[0.08em] text-tertiary mb-2">
            Your idea
          </div>
          <div className="flex select-none items-center gap-3 rounded-xl border border-border bg-surface px-4 py-3">
            <span className="text-[15px] md:text-[16px] text-foreground/90">
              {demo.idea.slice(0, typed)}
              {stage === 0 && typed < demo.idea.length && (
                <span className="ml-0.5 inline-block h-4 w-[2px] align-middle bg-accent animate-pulse" />
              )}
            </span>
            <span className="ml-auto inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <CornerDownLeft className="h-3.5 w-3.5" strokeWidth={2} />
            </span>
          </div>

          {/* Stage-specific content, morphs as the journey advances. */}
          <div className="mt-4 min-h-[200px]">
            <AnimatePresence mode="wait" initial={false}>
              <m.div
                key={stageKey}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.25, ease: "easeOut" }}
              >
                {stage === 0 && <StageHint />}
                {stage === 1 && (
                  <ClarifyStage
                    question={demo.question}
                    answer={demo.answer}
                    revealed={clarifyRevealed}
                  />
                )}
                {stage === 2 && (
                  <PromptStage
                    lines={demo.prompt}
                    revealed={promptRevealed}
                    copied={copied}
                  />
                )}
              </m.div>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Stage views ────────────────────────────────────────────────────────────

function StageHint() {
  return (
    <div className="flex h-[200px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border text-center">
      <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-tertiary">
        becomes
      </span>
      <span className="text-[13px] text-secondary">One question → your finished prompt</span>
    </div>
  );
}

function ClarifyStage({
  question,
  answer,
  revealed,
}: {
  question: string;
  answer: string;
  revealed: number;
}) {
  return (
    <div className="space-y-2.5">
      <div
        className={cn(
          "max-w-[85%] rounded-2xl rounded-bl-sm border border-border bg-surface px-3.5 py-2.5 text-[13px] leading-snug text-foreground/85 transition-all duration-300",
          revealed >= 1 ? "opacity-100 translate-y-0" : "opacity-0 translate-y-1"
        )}
      >
        {question}
      </div>
      <div
        className={cn(
          "ml-auto max-w-[85%] rounded-2xl rounded-br-sm border border-accent/25 bg-accent-subtle px-3.5 py-2.5 text-[13px] leading-snug text-foreground/85 transition-all duration-300",
          revealed >= 2 ? "opacity-100 translate-y-0" : "opacity-0 translate-y-1"
        )}
      >
        {answer}
      </div>
    </div>
  );
}

// Mirrors chat-markdown.tsx's real CodeBlock chrome (label left, copy button
// right) on purpose, so this demo doubles as an honest preview of the actual
// chat UI, not a separate invented mockup.
function PromptStage({
  lines,
  revealed,
  copied,
}: {
  lines: string[];
  revealed: number;
  copied: boolean;
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface">
      <div className="flex items-center justify-between border-b border-border px-3.5 py-2">
        <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-tertiary">
          Prompt
        </span>
        <span
          className={cn(
            "inline-flex items-center gap-1 text-[11.5px] transition-colors duration-300",
            copied ? "text-success" : "text-tertiary"
          )}
        >
          {copied ? (
            <>
              <Check className="h-3 w-3" strokeWidth={2.6} />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" strokeWidth={2} />
              Copy prompt
            </>
          )}
        </span>
      </div>
      <div className="space-y-1 px-3.5 py-3 font-mono text-[12px] leading-relaxed text-foreground/80">
        {lines.map((line, i) => (
          <div
            key={line}
            className={cn(
              "transition-all duration-300",
              i < revealed ? "opacity-100 translate-y-0" : "opacity-0 translate-y-1"
            )}
          >
            {line}
          </div>
        ))}
      </div>
    </div>
  );
}
