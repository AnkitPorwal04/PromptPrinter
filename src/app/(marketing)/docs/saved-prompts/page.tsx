import type { Metadata } from "next";
import Link from "next/link";
import { DocsShell } from "@/features/marketing/components/docs-shell";
import { docBySlug } from "@/shared/lib/docs-nav";
import { docMetadata } from "@/features/marketing/lib/article-metadata";

const doc = docBySlug("saved-prompts")!;

export const metadata: Metadata = docMetadata(doc);

export default function Page() {
  return (
    <DocsShell
      slug={doc.slug}
      title="Saving prompts"
      intro="A prompt that worked shouldn't get lost in your chat history. One click puts it in your saved prompts."
    >
      <h2>How do I save a prompt?</h2>
      <p>
        As soon as Finn has written you a finished prompt, there&apos;s a{" "}
        <strong>Save</strong> button at the top of the current answer. It puts
        the prompt from that answer in your saved prompts.
      </p>
      <p>
        Good to know: <strong>saving costs nothing and doesn&apos;t call a
        model.</strong> It only keeps the text you already have in front of you.
        That&apos;s why it doesn&apos;t count as a free prompt and is unlimited.
      </p>
      <p>
        If you&apos;ve already saved a prompt in this chat, or the chat was started with{" "}
        <strong>Use as starting point</strong>, saving a changed text asks where it should go:{" "}
        <strong>As a new version</strong> of the existing prompt or <strong>As a new prompt</strong>. A new
        version keeps the title and adds the text to the history.
      </p>

      <h2>Where do I find saved prompts?</h2>
      <p>
        In the account menu under <strong>Saved prompts</strong>, newest first.
        The list only shows the titles; one click expands a prompt. There you
        can copy it, rename it, change its text or delete it. On a computer
        the command palette (Ctrl/⌘ + K) finds a saved prompt by its title and
        opens it right there.
      </p>
      <p>
        You don&apos;t have to give it a title when saving: the title comes from
        the first line of the prompt. If it doesn&apos;t fit, change it at any
        time. For a shared prompt, the title is the heading people see under
        the link: if a new title contains a key or personal details,
        PromptPrinter asks first, just as sharing itself checks the title and
        text.
      </p>

      <h2>Can I fill in the placeholders of a saved prompt?</h2>
      <p>
        Yes. If the prompt contains placeholders in square brackets like <code>[your name]</code>, the
        expanded prompt shows <strong>Fill in placeholders</strong>, the same form as in the chat. What you
        type stays in your browser; <strong>Copy filled in</strong> takes the filled-in version, while the
        saved prompt keeps its placeholders. That turns a saved prompt into a template you fill in again and
        again. This also works on a shared link.
      </p>

      <h2>How do I build on a saved prompt?</h2>
      <p>
        With <strong>Use as starting point</strong>. This opens a new chat, in the prompt&apos;s project or
        without a project, and puts the prompt in the input field, with the line “Adapt this prompt:” above
        it. You add what should change and send it when you&apos;re ready; nothing goes to Finn before that.
        The saved prompt stays as it is until you save the new wording as a new version. The option appears
        on every prompt that fits into one message together with that line (up to 8,000 characters).
      </p>

      <h2>Can I change the text of a saved prompt?</h2>
      <p>
        Yes, with <strong>Edit text</strong> on the expanded prompt. Every change becomes a new version; the
        title stays. If the prompt is shared, the new version shows up under the link right away; if it then
        contains a key or personal details, PromptPrinter asks first, as with sharing. The same applies when
        you restore an old version or save as a new version in the chat, and also when it can&apos;t be
        checked at that moment whether the prompt is shared.
      </p>

      <h2>Can I see earlier versions?</h2>
      <p>
        Yes. From two versions on, the <strong>History</strong> appears below the prompt. There you pick two
        versions and see the difference word by word: removed text struck through, new text underlined.{" "}
        <strong>Restore version</strong> makes an old version the current one again; it&apos;s added as the
        newest version, so nothing is lost. The history is only deleted together with the prompt itself.
        Copying, sharing, the export and the terminal app always use the current version.
      </p>

      <h2>Can I use a prompt in my own code?</h2>
      <p>
        Yes, with <strong>Export for developers</strong> on the expanded prompt. You choose the format and
        the API, and the preview shows the result ready to copy:
      </p>
      <ul>
        <li>
          <strong>JSON</strong> as a request to an OpenAI-compatible API (that includes Ollama, LM Studio,
          vLLM and OpenRouter), to Anthropic or to Gemini.
        </li>
        <li>
          <strong>curl, Python and JavaScript</strong> as a ready-made call. Python only needs the standard
          library; JavaScript runs as an ES module with Node 18 or newer. For any other language, take the
          JSON and send it over HTTP.
        </li>
        <li>
          <strong>.prompt.md</strong> as a file with a YAML header (title, variables), for a repository in any
          language.
        </li>
      </ul>
      <p>
        In the export, empty placeholders become variables in double curly braces: <code>[your name]</code>{" "}
        becomes <code>{"{{your_name}}"}</code>. Whatever you filled in on the form goes straight into the
        text. The API key is never in the code, only in an environment variable, and the model appears as{" "}
        <code>MODEL_NAME</code> so that you fill it in yourself. If you like, the first paragraph becomes the
        system message; otherwise the whole prompt is in one message, just as Finn wrote it.
      </p>

      <h2>Can I export a prompt as a PDF?</h2>
      <p>
        Yes, a saved prompt can be exported as a PDF, handy for passing it on or
        adding it to documentation. Copying and the Markdown export work too.
      </p>

      <h2>Does saving create other documents automatically?</h2>
      <p>
        Saving creates no package of several documents, no product plan and no
        automatically generated collection. PromptPrinter doesn&apos;t generate
        anything in the background or without you doing something. There&apos;s
        exactly one way to a saved prompt, and you take it deliberately: you
        see the prompt, you like it, you save it.
      </p>

      <h2>Does Finn know my saved prompts?</h2>
      <p>
        A project&apos;s most recently saved prompt is passed to future chats in
        the same project as a reference. That helps when you keep working on
        something: Finn then knows what you last arrived at together, without
        you pasting it in again.
      </p>

      <h2>Can I save outside a project too?</h2>
      <p>
        Yes. Saved prompts belong to your account, not to a project: the{" "}
        <strong>Save</strong> button is in every chat, including chats outside a
        project. If you save in a <Link href="/docs/projects">project</Link>{" "}
        chat, PromptPrinter also assigns the prompt to that project. You can
        also download any answer as a Markdown file.
      </p>
    </DocsShell>
  );
}
