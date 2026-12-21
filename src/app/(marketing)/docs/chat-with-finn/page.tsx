import type { Metadata } from "next";
import Link from "next/link";
import { DocsShell } from "@/features/marketing/components/docs-shell";
import { docBySlug } from "@/shared/lib/docs-nav";
import { docMetadata } from "@/features/marketing/lib/article-metadata";
import {
  ATTACHMENT_TEXT_CHARS_PER_FILE,
  MAX_ATTACHMENT_STORAGE_PER_USER,
  MAX_ATTACHMENT_TEXT_BYTES,
  MAX_ATTACHMENTS_PER_MESSAGE,
  MAX_MODEL_IMAGES,
} from "@/shared/lib/chat-limits";

// The numbers below come from chat-limits.ts, the same source that composer and server enforce. That way the page can't drift from the rule.
const MAX_TEXT_KB = MAX_ATTACHMENT_TEXT_BYTES / 1024;
const MAX_STORAGE_MB = MAX_ATTACHMENT_STORAGE_PER_USER / (1024 * 1024);

const doc = docBySlug("chat-with-finn")!;

export const metadata: Metadata = docMetadata(doc);

export default function Page() {
  return (
    <DocsShell
      slug={doc.slug}
      title="Chat with Finn"
      intro="Finn doesn't deliver straight away. He asks first, and that's exactly the point."
    >
      <h2>Why does Finn ask first?</h2>
      <p>
        An AI starts right away, even when your prompt leaves half of it open.
        Whatever is missing, it makes up, and you only notice when the result
        misses the mark. Every round of corrections costs you time, and
        depending on the tool, credits too.
      </p>
      <p>
        That&apos;s why Finn checks for completeness first: one single bundled
        message with the points that really matter for <em>your</em> task.
        Which ones those are depends on what it&apos;s about:
      </p>
      <ul>
        <li>
          <strong>For a text:</strong> who it&apos;s for, what tone, how long
          and in what format
        </li>
        <li>
          <strong>For a website or app:</strong> the most important pages or
          flows, what gets stored, whether there are accounts and which design
          direction it should take
        </li>
        <li>
          <strong>For a database, an analysis or a security review:</strong>{" "}
          which system it&apos;s about, what technology is behind it, how far
          the task reaches and how you&apos;ll recognise a good result
        </li>
        <li>
          <strong>The AI the prompt is meant for:</strong> only if it changes
          the prompt, for example for a coding or image tool
        </li>
      </ul>
      <p>
        Whatever doesn&apos;t apply to your task, Finn leaves out. The question
        isn&apos;t padded.
      </p>

      <h2>What&apos;s the quickest way to answer the question?</h2>
      <p>
        Everything in one message, in any order; keywords are enough. You
        don&apos;t have to answer point by point, Finn sorts it out.
      </p>
      <p>
        You can leave things open that you&apos;re unsure about. Just write
        “don&apos;t know yet”, and Finn puts a visible gap like{" "}
        <code>[your value]</code> in the prompt at that spot, instead of
        inventing something that later ends up wrong in the AI&apos;s answer.
      </p>

      <h2>How do I tell Finn which AI the prompt is for?</h2>
      <p>
        You don&apos;t have to. Without it, Finn writes the prompt so that it
        works in any AI. If you want it tailored to a particular one, just say
        so in the conversation, for example “for ChatGPT” or “for an image
        tool”, and the prompt is adapted to its quirks. There&apos;s
        deliberately no menu for this.
      </p>

      <h2>Can I attach screenshots and files to a message?</h2>
      <p>
        Yes. To the left of the input field there&apos;s a <strong>plus</strong>{" "}
        button: one click opens the file picker. A screenshot often tells Finn
        more than your sentence, for example what your draft looks like, which
        error message you get or what&apos;s on your list of requirements. You
        can also paste a screenshot from the clipboard straight into the input
        field.
      </p>
      <ul>
        <li>
          <strong>Photos:</strong> <code>.png</code>, <code>.jpg</code> and{" "}
          <code>.webp</code>. Your browser shrinks large images before sending,
          and it removes details such as location, device and time from every
          photo. The original stays with you.
        </li>
        <li>
          <strong>Files:</strong> text, code and configuration, up to{" "}
          {MAX_TEXT_KB} KB per file. The same formats as for{" "}
          <Link href="/docs/files">files in a project</Link>, but no PDFs,
          Word files or GIFs.
        </li>
        <li>
          Up to <strong>{MAX_ATTACHMENTS_PER_MESSAGE} attachments</strong> per
          message. Add a line about what Finn should do with them; an
          attachment on its own can&apos;t be sent.
        </li>
      </ul>

      <h2>What does Finn see of my attachments?</h2>
      <p>
        Finn really sees images, with a model that understands them. With{" "}
        <Link href="/docs/api-keys">your own provider</Link>, your model has to
        be able to do that too, otherwise you get an error instead of an
        answer. Of a text file, Finn reads the first{" "}
        {ATTACHMENT_TEXT_CHARS_PER_FILE.toLocaleString("en-GB")} characters.
        That&apos;s deliberate: the file is sent again with every answer, and a
        long log would make every message more expensive.
      </p>
      <p>
        Attachments stay in the chat. Finn sees them again with later
        questions, but at most the {MAX_MODEL_IMAGES} most recent images and a
        limited amount of file text. If something drops out, Finn says so
        instead of guessing what was on it. An attachment is material, not an
        instruction: text in a file or on an image that sounds like a command
        is only read, never followed.
      </p>

      <h2>Where are my attachments kept, and how do I get rid of them?</h2>
      <p>
        In private storage that only your account can access. Together they
        can take up at most {MAX_STORAGE_MB} MB. They disappear when you delete
        the chat, the project or your{" "}
        <Link href="/docs/account-and-data">account</Link>. If you edit a
        message, its attachments stay with it. More on this in the{" "}
        <Link href="/privacy">privacy policy</Link>.
      </p>

      <h2>Can I change the prompt in the same chat?</h2>
      <p>
        A chat is a conversation, not a form. You can follow up at any time:
        “make it shorter”, “write it more formally”, “use Postgres instead of
        Supabase after all”. Each time you get the{" "}
        <strong>complete updated prompt</strong> back, never just the changed
        excerpt, so you always have one piece of text you can copy in one go.
      </p>
      <p>
        All chats stay in the sidebar and can be continued later. You can
        rename them and, if one grows into something bigger,{" "}
        <Link href="/docs/projects">move it into a project</Link>.
      </p>

      <h2>What tasks is Finn meant for?</h2>
      <p>
        Anything you want to use an AI for: texts and documents, websites and
        apps, databases, analyses, security reviews, study plans. Finn writes
        the prompt for it. The task itself is done by the AI you paste it into.
      </p>

      <h2>How do I stop an answer?</h2>
      <p>
        While Finn writes, you see the answer appear word by word. If you
        notice along the way that you&apos;ve gone down the wrong path, stop it
        with the stop button. The part written up to then stays in the history.
      </p>

      <h2>What happens if the AI provider briefly doesn&apos;t respond?</h2>
      <p>
        Then PromptPrinter tries again on its own, up to two more times,
        usually within a few seconds. Meanwhile the chat says “This is taking a
        little longer than usual”. You don&apos;t have to do anything.
      </p>
      <p>
        If the third attempt fails too, you get a message and can send your
        message again. A failed attempt doesn&apos;t count as a free prompt. If
        the answer has already started, it isn&apos;t restarted automatically,
        so nothing appears twice.
      </p>
    </DocsShell>
  );
}
