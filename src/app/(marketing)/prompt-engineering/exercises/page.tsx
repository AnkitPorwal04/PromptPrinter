import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Cite, Exercise, Section } from "@/features/marketing/components/guide/guide-blocks";
import { GuideChapterPage } from "@/features/marketing/components/guide/guide-chapter";
import { PromptBlock } from "@/features/marketing/components/guide/prompt-block";
import { guideMetadata } from "@/features/marketing/lib/article-metadata";
import { guideChapter, guideHref } from "@/features/marketing/lib/guide-nav";

const chapter = guideChapter("exercises");

export const metadata: Metadata = guideMetadata(chapter);

/** An exercise with a section of its own: task, below it behind a click a possible solution. */
function Task({ id, title, task, answer }: { id: string; title: string; task: ReactNode; answer: ReactNode }) {
  return (
    <Section chapter={chapter} id={id}>
      <Exercise title={title} answerLabel="One possible answer" answer={answer}>
        {task}
      </Exercise>
    </Section>
  );
}

function Basics() {
  return (
    <>
      <Task
        id="specific"
        title="Rewrite a vague request"
        task={<p>Turn <em>“Help me with my presentation.”</em> into a prompt a model can act on.</p>}
        answer={
          <>
            <PromptBlock
              label="Example"
              text={`Help me structure a 10-minute presentation on [topic] for colleagues who don't know it.
Give me an outline with a time per section and one question I should expect at the end.`}
            />
            <p>It names the length, the audience and the shape of the result. Yours may differ; check the same points.</p>
          </>
        }
      />
      <Task
        id="add-context"
        title="Move a meeting"
        task={<p>You need to move a meeting. Write the prompt with all the context a model needs to draft the message.</p>}
        answer={
          <PromptBlock
            label="Example"
            text={`Write a short message to the project team moving Tuesday's meeting.
Reason: the venue is unavailable. New options: [date 1] or [date 2].
Ask everyone to reply by [day]. Friendly, no more than five sentences.`}
          />
        }
      />
    </>
  );
}

function Techniques() {
  return (
    <>
      <Task
        id="show"
        title="Teach a pattern"
        task={<p>You want product titles in one fixed pattern. Write a prompt with three examples, one of them tricky.</p>}
        answer={
          <PromptBlock
            label="Example"
            text={`Write product titles in the pattern of these examples.

<examples>
In: blue kettle 1.7 litres
Out: Kettle · Blue · 1.7 L

In: steel pan, 24 cm
Out: Pan · Steel · 24 cm

In: set of 4 mugs (white)
Out: Mug set of 4 · White
</examples>

In: [your products]`}
          />
        }
      />
      <Task
        id="split"
        title="Split a big task"
        task={<p><em>“Plan our club&apos;s anniversary: budget, programme and invitations.”</em> Turn it into a chain.</p>}
        answer={
          <ol>
            <li>List the questions that decide the budget and the programme. You answer them.</li>
            <li>Draft three programme options within the budget. You pick one.</li>
            <li>Build the budget table for that option.</li>
            <li>Write the invitation from the chosen programme.</li>
          </ol>
        }
      />
    </>
  );
}

function Repair() {
  return (
    <>
      <Task
        id="fix"
        title="Find what is wrong"
        task={
          <>
            <p>This prompt keeps failing. Name the problems, then rewrite it.</p>
            <PromptBlock
              label="Broken prompt"
              text={`Write a VERY detailed but short answer. Don't use lists. Don't be boring.
IMPORTANT: use lists for the steps!!!`}
            />
          </>
        }
        answer={
          <>
            <p>
              It contradicts itself (detailed or short, no lists or lists), shouts and leans on don&apos;ts.
            </p>
            <PromptBlock
              label="Rewritten"
              text={`Explain how to [task] in under 150 words. Start with one sentence on when it is useful,
then give the steps as a numbered list.`}
            />
          </>
        }
      />
      <Task
        id="your-task"
        title="Your own task"
        task={
          <p>
            Take a real task from this week. Write it with the parts from{" "}
            <Link href={guideHref("anatomy")}>Anatomy of a prompt</Link>, run it, change one thing and run it again.
          </p>
        }
        answer={
          <ul>
            <li>Could a colleague follow your prompt without asking a question <Cite id="anthropic-best" />?</li>
            <li>Did your change fix what you meant to fix, and nothing else get worse?</li>
            <li>Would you reuse the prompt next week? If so, keep it.</li>
          </ul>
        }
      />
    </>
  );
}

export default function Page() {
  return (
    <GuideChapterPage
      chapter={chapter}
      intro="Reading helps; writing teaches. Try each exercise before you open the answer, then run your prompt in any AI."
    >
      <Basics />
      <Techniques />
      <Repair />
    </GuideChapterPage>
  );
}
