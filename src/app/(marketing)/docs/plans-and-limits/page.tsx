import type { Metadata } from "next";
import Link from "next/link";
import { DocsShell } from "@/features/marketing/components/docs-shell";
import { docBySlug } from "@/shared/lib/docs-nav";
import { FREE_TRIAL, PLAN_LIMITS } from "@/shared/lib/plans";
import { docMetadata } from "@/features/marketing/lib/article-metadata";

const doc = docBySlug("plans-and-limits")!;

export const metadata: Metadata = docMetadata(doc);

// The numbers come from the same module with which the server enforces them, so the page doesn't silently deviate from the real
// limits. The address /docs/plans-and-limits stays even though there is only one plan: help, comparisons and the contact page link to it.
const free = PLAN_LIMITS.free;

export default function Page() {
  return (
    <DocsShell
      slug={doc.slug}
      title="Plans and limits"
      intro="PromptPrinter costs nothing. There are still a few limits; here's which ones and why."
    >
      <h2>What does PromptPrinter cost?</h2>
      <p>
        Nothing. There&apos;s no paid plan; PromptPrinter is{" "}
        <Link href="/open-source">free and open source</Link>. The{" "}
        <strong>first three prompts are on me</strong>, without any key.
        After that you need{" "}
        <Link href="/docs/api-keys">your own API key</Link> (Anthropic,
        OpenAI, Gemini or another OpenAI-compatible provider), and then
        everything runs on your own access. How to get a free Gemini key is
        under{" "}
        <Link href="/docs/api-keys">Your own API keys</Link>.
      </p>
      <ul>
        <li>
          <strong>{free.projects} projects</strong>
        </li>
        <li>
          <strong>{FREE_TRIAL.prompts} free prompts</strong>, then{" "}
          <strong>your own API key</strong>, with no message limit
        </li>
        <li>Copying, Markdown and PDF export</li>
      </ul>

      <h2>How are the free prompts counted?</h2>
      <p>
        What counts is the <strong>finished prompt</strong>, not my question
        before it and not your message. The three apply once per account, not
        per month. So that nobody stretches the allowance with questions alone,
        it also ends after {FREE_TRIAL.turns} answers from me, even if there
        hasn&apos;t been a third prompt yet. A failed attempt doesn&apos;t count.
      </p>
      <p>
        Because accounts can be created without confirmation, the free
        allowance is also limited per internet connection and day. If
        it&apos;s used up one day, it continues the next, or straight away with
        your own key.
      </p>
      <p>
        The free prompts run on my model access at{" "}
        <strong>Z.ai in Singapore</strong>. That&apos;s why, before the first
        one, I ask you once whether you agree to your messages going there.
        You can withdraw that in Settings, and then I only answer with your own
        key. The details are in the{" "}
        <Link href="/privacy">privacy policy</Link>.
      </p>

      <h2>What applies with your own key?</h2>
      <p>
        If you add{" "}
        <Link href="/docs/api-keys">your own API key</Link>, there&apos;s no
        message limit. You pay for model usage directly with your provider.
        After the three free prompts, that&apos;s not a bonus but the
        requirement for further chats.
      </p>
      <p>
        Analysing a project (reading in its{" "}
        <Link href="/docs/projects">memory</Link> once) only runs with your
        own key; the free prompts are for the chat.
      </p>

      <h2>How many projects can I create?</h2>
      <p>
        Up to {free.projects} at a time. If you delete one, there&apos;s room
        for a new one. Chats without a project don&apos;t count.
      </p>

      <h2>What doesn&apos;t count at all?</h2>
      <ul>
        <li>
          <Link href="/docs/saved-prompts">Saving prompts</Link>, which doesn&apos;t
          call a model
        </li>
        <li>Copying, Markdown and PDF export</li>
        <li>Creating projects, uploading files, renaming chats</li>
      </ul>

      <h2>Is there an hourly limit?</h2>
      <p>
        Yes, an hourly cap, even with your own key. It isn&apos;t about saving
        money; it stops a script or a bug from bringing the service down for
        everyone. In normal use you won&apos;t notice it. If you do run into
        it, you get a clear message and can try again shortly afterwards.
      </p>

      <h2>What happens when a limit is reached?</h2>
      <p>
        You get a clear message that says which limit it was and what you can
        do. Nothing is lost; your chats and projects stay complete and
        readable.
      </p>

      <h2>And if I run PromptPrinter myself?</h2>
      <p>
        Then there are no free prompts and no need for your own key: every
        account chats on your own model. How that works is on{" "}
        <Link href="/open-source">Free and open source</Link>.
      </p>
    </DocsShell>
  );
}
