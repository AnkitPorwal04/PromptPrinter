import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Checklist, Cite, FinnNote, Section } from "@/features/marketing/components/guide/guide-blocks";
import { GuideChapterPage } from "@/features/marketing/components/guide/guide-chapter";
import { PromptBlock } from "@/features/marketing/components/guide/prompt-block";
import { guideMetadata } from "@/features/marketing/lib/article-metadata";
import { guideChapter } from "@/features/marketing/lib/guide-nav";
import { ANALYSIS, CODE_REVIEW, IMAGE, LEARNING, SKELETON, WRITING } from "@/features/marketing/lib/guide-templates";

const chapter = guideChapter("templates");

export const metadata: Metadata = guideMetadata(chapter);

/** A section with a template: one sentence on when it fits, then the text to copy. */
function Template({ id, label, text, children }: { id: string; label: string; text: string; children: ReactNode }) {
  return (
    <Section chapter={chapter} id={id}>
      <p>{children}</p>
      <PromptBlock label={label} text={text} />
    </Section>
  );
}

function Templates() {
  return (
    <>
      <Template id="skeleton" label="General skeleton" text={SKELETON}>
        The parts from the anatomy chapter as a fill-in form. Delete the lines your task doesn&apos;t need.
      </Template>
      <Template id="writing" label="Writing" text={WRITING}>
        For letters, emails, posts and notices. The facts line keeps invented details out.
      </Template>
      <Template id="analysis" label="Analysing a document" text={ANALYSIS}>
        For contracts, reports and long threads. It asks for quotes first <Cite id="anthropic-hallucinations" /> and
        puts the question at the end, as Google advises for Gemini 3 <Cite id="google-strategies" />.
      </Template>
      <Template id="code-review" label="Reviewing code" text={CODE_REVIEW}>
        For a second pair of eyes on a function or a file. It orders what to look for.
      </Template>
      <Template id="learning" label="Learning something" text={LEARNING}>
        For studying a topic step by step instead of getting a wall of text.
      </Template>
      <Template id="images" label="Making an image" text={IMAGE}>
        Image tools differ, so treat this as a starting point and adapt it to the one you use.
      </Template>
    </>
  );
}

function Check() {
  return (
    <Section chapter={chapter} id="checklist">
      <p>Run through this before you send a prompt that matters:</p>
      <Checklist
        items={[
          "Is the task clear, and what the result is for?",
          "Does the model know who will read it?",
          <>
            Is the material in the prompt, and would a colleague understand it <Cite id="anthropic-best" />?
          </>,
          "Do any limits contradict each other?",
          "Did you name the format?",
          "Are gaps marked instead of left to be invented?",
          "Is there any private detail you can replace with a placeholder?",
          "Have you tried it on a real input?",
        ]}
      />
      <FinnNote state="delivering" title="Finn's tip">
        <p>Save the prompts that work, with a note on what they are for. Your own collection beats any template.</p>
      </FinnNote>
    </Section>
  );
}

export default function Page() {
  return (
    <GuideChapterPage
      chapter={chapter}
      intro="Starting points you can copy. Fill the [square brackets], except the gaps a template keeps on purpose, delete what you don't need and test the result."
    >
      <Templates />
      <Check />
    </GuideChapterPage>
  );
}
