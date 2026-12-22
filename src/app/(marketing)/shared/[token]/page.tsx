import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { AnimatedMascot } from "@/shared/brand/animated-mascot";
import { Button } from "@/shared/ui/button";
import { SharedPromptCopy } from "@/features/prompts/components/shared-prompt-copy";
import { PlaceholderForm } from "@/shared/ui/placeholder-form";
import { ScrollPre } from "@/shared/ui/scroll-region";
import { loadSharedPrompt } from "@/server/prompt-share";
import { checkPrompt } from "@/shared/lib/prompt-check";
import { I18nProvider } from "@/shared/i18n/provider";
import { messagesFor } from "@/server/i18n";

// The page is English like the whole website, also where it shows texts from the app's dictionary.
const en = messagesFor("en");

// A shared prompt comes from someone else: what an agent would run or follow (commands, file access, attempts to lift earlier
// rules) stands as a hint above copying, as in the chat. Keys and personal details are already checked by the dialog before sharing.
const SHARED_RISKS = new Set(["command", "override", "file"]);
import { rateLimit, rateLimitKey } from "@/server/security/rate-limit";

// A shared prompt (migration 0057, server/prompt-share.ts). Public, but never in the index: every shared address is a private link
// that someone passed on. The page shows title and text, nothing about the person behind it, and invites to one's own prompt with
// Finn. An unknown, revoked or deleted token is a 404. Rate limit per address so nobody tries tokens out; the tokens themselves
// can't be guessed anyway.

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "A shared prompt",
  description: "A prompt someone made with PromptPrinter and shared with you.",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

export default async function SharedPromptPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  // rateLimitKey reads the address from a request's headers; a page has none, so one from its headers.
  const visit = new Request("https://promptprinter.local/shared", { headers: await headers() });
  const rl = await rateLimit(rateLimitKey(visit, "share-view"), { limit: 60, windowMs: 10 * 60 * 1000 });
  if (!rl.allowed) {
    return (
      <section id="main-content" tabIndex={-1} className="container-x pt-32 pb-24 text-center focus:outline-hidden md:pt-40">
        <h1 className="text-[28px] font-semibold tracking-[-0.02em] text-foreground">Take a breather.</h1>
        <p className="mt-3 text-secondary">A lot of requests just came from here. Try again in a few minutes.</p>
      </section>
    );
  }

  const prompt = await loadSharedPrompt(token);
  if (!prompt) notFound();
  const risks = checkPrompt(prompt.content).filter((r) => SHARED_RISKS.has(r.kind));

  return (
    <>
      <section id="main-content" tabIndex={-1} className="container-x pt-32 pb-12 focus:outline-hidden md:pt-40">
        <div className="mx-auto max-w-3xl">
          <p className="text-[14px] text-secondary">Someone shared this prompt with you.</p>
          <h1 className="mt-2 text-balance text-[30px] font-semibold leading-[1.1] tracking-[-0.03em] text-foreground md:text-[40px]">
            {prompt.title || "A shared prompt"}
          </h1>
          <div className="mt-8 overflow-hidden rounded-2xl border border-border bg-surface-raised">
            <ScrollPre
              label={prompt.title || "A shared prompt"}
              className="max-h-[70vh] overflow-auto whitespace-pre-wrap px-5 py-4 font-mono text-[13.5px] leading-[1.7] text-foreground focus-visible:ring-inset"
            >
              {prompt.content}
            </ScrollPre>
            {risks.length > 0 && (
              <div role="note" className="border-t border-border bg-warning/10 px-5 py-3 text-[13px] text-foreground">
                {en.chat.promptCheck.intro}{" "}
                {risks.map((r) => `${en.chat.promptCheck[r.kind]} (${r.samples.join(", ")})`).join("; ")}
              </div>
            )}
            {/* The form takes its texts from the app's dictionary: the provider passes the English one in, as the (app) layout passes that of the chosen language. The inputs stay in the browser. */}
            <I18nProvider locale="en" messages={en}>
              <PlaceholderForm
                prompt={prompt.content}
                hint="What you enter stays in this browser and goes to no one."
                className="md:px-5"
              />
            </I18nProvider>
            <div className="flex items-center justify-end border-t border-border px-3 py-2">
              <SharedPromptCopy content={prompt.content} />
            </div>
          </div>
          <p className="mt-3 text-[13px] text-tertiary">
            Copy it into the AI of your choice. Check first that everything in it fits your task.
          </p>
        </div>
      </section>

      <section className="container-x pb-24 md:pb-32">
        <div className="mx-auto flex max-w-3xl flex-col items-center gap-5 rounded-2xl border border-accent/60 bg-accent/30 px-6 py-10 text-center">
          <AnimatedMascot state="welcoming" motion="bob" size={96} alt="" />
          <h2 className="text-balance text-[24px] font-semibold leading-[1.15] tracking-[-0.02em] text-foreground md:text-[30px]">
            Make your own prompt with Finn.
          </h2>
          <p className="max-w-xl text-[15.5px] leading-[1.7] text-secondary">
            You tell me what you have in mind. I ask once, briefly, what matters for the task, and then you get a
            prompt like this one, for any AI.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Button asChild variant="primary">
              <Link href="/signup">Start with Finn</Link>
            </Button>
            <Button asChild variant="ghost">
              <Link href="/#features">How it works</Link>
            </Button>
          </div>
        </div>
      </section>
    </>
  );
}
