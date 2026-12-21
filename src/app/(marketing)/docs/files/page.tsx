import type { Metadata } from "next";
import Link from "next/link";
import { DocsShell } from "@/features/marketing/components/docs-shell";
import { docBySlug } from "@/shared/lib/docs-nav";
import {
  ALLOWED_FILE_EXTENSIONS,
  MAX_FILES_PER_PROJECT,
  MAX_IMAGE_BYTES,
  MAX_LOCKFILE_BYTES,
  MAX_PROJECT_FILE_BYTES,
  MAX_TEXT_FILE_BYTES,
  fileKind,
} from "@/features/projects/lib/project-files";
import {
  ANALYSIS_TEXT_PER_FILE_BUDGET,
  ANALYSIS_TEXT_TOTAL_BUDGET,
  FILES_PER_FILE_CAP,
  FILES_PER_FILE_CAP_WITH_BRAIN,
  FILES_TOTAL_BUDGET,
  FILES_TOTAL_BUDGET_WITH_BRAIN,
  MAX_ANALYSIS_IMAGES,
} from "@/features/projects/lib/context-budgets";
import { BRAIN_PROMPT_BUDGET } from "@/shared/lib/project-brain";
import { docMetadata } from "@/features/marketing/lib/article-metadata";

const doc = docBySlug("files")!;

export const metadata: Metadata = docMetadata(doc);

// Every limit on this page comes from the module that enforces it (project-files.ts on upload, context-budgets.ts and
// project-brain.ts in the context), so the article doesn't deviate from the rule. The formats are derived with fileKind() for the
// same reason: no extension stands under a size that the upload doesn't allow for it.
const chars = (n: number) => n.toLocaleString("en-GB");
const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const ANALYSIS_IMAGES = NUMBER_WORDS[MAX_ANALYSIS_IMAGES] ?? String(MAX_ANALYSIS_IMAGES);

const MAX_TEXT_KB = MAX_TEXT_FILE_BYTES / 1024;
const MAX_LOCKFILE_MB = MAX_LOCKFILE_BYTES / (1024 * 1024);
const MAX_IMAGE_MB = MAX_IMAGE_BYTES / (1024 * 1024);
const MAX_PROJECT_MB = MAX_PROJECT_FILE_BYTES / (1024 * 1024);

const TEXT_FORMATS = ALLOWED_FILE_EXTENSIONS.filter((ext) => fileKind(`x${ext}`) === "text");
const IMAGE_FORMATS = ALLOWED_FILE_EXTENSIONS.filter((ext) => fileKind(`x${ext}`) === "image");

export default function Page() {
  return (
    <DocsShell
      slug={doc.slug}
      title="Files in a project"
      intro="Instead of typing out your context, attach it: notes, a database schema, an example file."
    >
      <h2>How do I upload a file?</h2>
      <p>
        In a project, the context panel has a <strong>Files</strong> section.
        Whatever you upload there is available to Finn in every chat of this
        project. For a single message, there&apos;s the plus button in the
        chat, see <Link href="/docs/chat-with-finn">Chat with Finn</Link>.
      </p>

      <h2>Which files are allowed?</h2>
      <p>Three kinds of files are allowed, each with its own size limit:</p>
      <ul>
        <li>
          <strong>Text, code and configuration, up to {MAX_TEXT_KB} KB:</strong>{" "}
          <code>{TEXT_FORMATS.join(", ")}</code>
        </li>
        <li>
          <strong>Lockfiles, up to {MAX_LOCKFILE_MB} MB:</strong> anything ending
          in <code>.lock</code> (such as <code>yarn.lock</code>), plus{" "}
          <code>package-lock.json</code> and <code>pnpm-lock.yaml</code>. They
          may be larger than a note because in a medium-sized project they
          quickly reach several hundred KB.
        </li>
        <li>
          <strong>Images, up to {MAX_IMAGE_MB} MB:</strong>{" "}
          <code>{IMAGE_FORMATS.join(", ")}</code>
        </li>
      </ul>
      <p>
        On top of that, two limits apply to the whole project:{" "}
        <strong>at most {MAX_FILES_PER_PROJECT} files</strong>, which together
        may take up <strong>at most {MAX_PROJECT_MB} MB</strong>.
      </p>

      <h2>What are images for?</h2>
      <p>
        Images, such as screenshots of your app, are sources for the
        project&apos;s <Link href="/docs/projects">memory</Link>. During the
        analysis, PromptPrinter looks at up to {ANALYSIS_IMAGES} of them and
        reads the design direction from them: layout, colours, the style of the
        controls. It&apos;s the {ANALYSIS_IMAGES} you uploaded first; any others
        stay in the project but aren&apos;t used.
      </p>
      <p>
        A project&apos;s images don&apos;t come along into your chats by
        themselves. So Finn doesn&apos;t see them directly, only what the
        analysis recorded from them. Without an analysis, a project image stays
        invisible to him. If you want Finn to actually look at a screenshot,
        attach it to a message with the plus button.
      </p>

      <h2>What doesn&apos;t work?</h2>
      <p>
        The upload rejects anything missing from the lists above. That mainly
        affects PDFs, Word files, Excel spreadsheets, GIFs and design files
        from Figma or Sketch. From a PDF or Word document, copy the relevant
        part into a <code>.md</code> or <code>.txt</code> file instead; export a
        spreadsheet as <code>.csv</code> and a design as <code>.png</code>.
      </p>

      <h2>Which files work well?</h2>
      <ul>
        <li>a database schema or an SQL excerpt</li>
        <li>your notes on the audience or the feature set</li>
        <li>a style guide or a list of design rules</li>
        <li>a <code>.csv</code> with sample data, so the fields are clear</li>
        <li>an existing <code>README.md</code> from your repo</li>
        <li>
          a <code>package.json</code> or <code>tsconfig.json</code> that shows
          your stack
        </li>
      </ul>

      <h2>How much of my files reaches Finn?</h2>
      <p>
        The files share one context budget. That sounds small, but it&apos;s
        deliberate: the context is sent with <em>every</em> chat message, and
        an unlimited amount would make every message expensive. How big the
        budget is depends on whether your project already has a{" "}
        <Link href="/docs/projects">memory</Link>:
      </p>
      <ul>
        <li>
          <strong>Without memory:</strong> around {chars(FILES_TOTAL_BUDGET)}{" "}
          characters in total, at most about {chars(FILES_PER_FILE_CAP)} per
          file.
        </li>
        <li>
          <strong>With memory:</strong> around{" "}
          {chars(FILES_TOTAL_BUDGET_WITH_BRAIN)} characters in total, at most
          about {chars(FILES_PER_FILE_CAP_WITH_BRAIN)} per file. On top of that
          comes the memory block itself, at most {chars(BRAIN_PROMPT_BUDGET)}{" "}
          characters.
        </li>
      </ul>
      <p>
        The smaller file budget is no loss. What Finn needs to know about the
        stack and structure is already in the memory then, and doesn&apos;t
        have to be read from the raw files again with every message. Together
        that&apos;s at most {chars(FILES_TOTAL_BUDGET_WITH_BRAIN + BRAIN_PROMPT_BUDGET)}{" "}
        instead of {chars(FILES_TOTAL_BUDGET)} characters.
      </p>
      <p>In practice, that means:</p>
      <ul>
        <li>
          <code>.md</code> files come first, then the rest in the order you
          uploaded them
        </li>
        <li>files that are too long are shortened, not left out</li>
        <li>
          anything that doesn&apos;t fit into the budget at all is at least
          named to Finn, so he knows it exists
        </li>
        <li>
          images in the project don&apos;t count, they don&apos;t go into the
          chat
        </li>
      </ul>
      <p>
        The practical upshot: <strong>a short, targeted file beats a complete
        export.</strong> Upload the schema rather than the whole database dump.
      </p>
      <p>
        The one-off analysis for the memory, on the other hand, reads much more:
        files and repository together up to{" "}
        {chars(ANALYSIS_TEXT_TOTAL_BUDGET)} characters of text, up to{" "}
        {chars(ANALYSIS_TEXT_PER_FILE_BUDGET)} per file. It reads thoroughly
        once, and the result then travels along with every message.
      </p>

      <h2>Does Finn follow instructions from a file?</h2>
      <p>
        The content of your files is explicitly treated as background material.
        If it contains text that sounds like an instruction, that text is only
        read, never followed. That protects you when you attach files from
        someone else, such as a document you didn&apos;t write yourself. You
        give instructions in the <Link href="/docs/projects">Instructions</Link>{" "}
        field or directly in the chat.
      </p>

      <h2>How do I delete a file?</h2>
      <p>
        You can remove files one by one. They&apos;re kept in private storage
        that only your own account can access, and they disappear completely
        when you delete the file, the project or your{" "}
        <Link href="/docs/account-and-data">account</Link>.
      </p>
    </DocsShell>
  );
}
