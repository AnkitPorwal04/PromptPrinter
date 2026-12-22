import type { Metadata } from "next";
import Link from "next/link";
import { DocsShell } from "@/features/marketing/components/docs-shell";
import { docBySlug } from "@/shared/lib/docs-nav";
import { ScrollPre } from "@/shared/ui/scroll-region";
import { docMetadata } from "@/features/marketing/lib/article-metadata";
import { LICENSE_URL, REPO_URL, SELF_HOSTING_GUIDE_URL } from "@/features/marketing/lib/open-source";
import {
  SELF_HOSTING_APP_URL,
  SELF_HOSTING_ENV_COPY,
  SELF_HOSTING_ENV_LINES,
  SELF_HOSTING_MODEL_COMMAND,
  SELF_HOSTING_SETUP_COMMANDS,
  SELF_HOSTING_START_COMMAND,
} from "@/features/marketing/lib/self-hosting";

const doc = docBySlug("self-hosting")!;

export const metadata: Metadata = docMetadata(doc);

// The short version of docs/SETUP.md, "Self-hosting", for people who want PromptPrinter with Ollama on their own machine. The
// commands come from features/marketing/lib/self-hosting.ts, a test compares them with the guide. Everything else (Docker, reverse
// proxy, time limits) stands only there, the article links it.

const DOCKER_GUIDE_URL = SELF_HOSTING_GUIDE_URL.replace("#self-hosting", "#with-docker");

export default function Page() {
  return (
    <DocsShell
      slug={doc.slug}
      title="Self-hosting"
      intro="PromptPrinter is open source. You can run the whole app on your own computer, with a free model through Ollama. Your chats then go to no outside service, not even to promptprinter.app."
    >
      <h2>What do I need?</h2>
      <ul>
        <li>
          <a href="https://ollama.com" target="_blank" rel="noopener noreferrer">
            Ollama
          </a>{" "}
          for the model. Any other server with OpenAI&apos;s chat API works too, for example LM Studio.
        </li>
        <li>Node 24 and Git.</li>
        <li>Docker, for the database: it runs as a local Supabase stack on your computer.</li>
      </ul>
      <p>
        The code is on{" "}
        <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
          GitHub
        </a>
        , under the{" "}
        <a href={LICENSE_URL} target="_blank" rel="noopener noreferrer">
          MIT License
        </a>
        . The name, the logo and the images of Finn are excluded.
      </p>

      <h2>How do I set it up?</h2>
      <ol>
        <li>
          Get a model. Ollama then listens on <code>http://localhost:11434</code>.
          <ScrollPre label="Command">
            <code>{SELF_HOSTING_MODEL_COMMAND}</code>
          </ScrollPre>
        </li>
        <li>
          Get the code and start the database. The last command shows <code>ANON_KEY</code> and{" "}
          <code>SERVICE_ROLE_KEY</code>, which you&apos;ll need in a moment.
          <ScrollPre label="Command">
            <code>{SELF_HOSTING_SETUP_COMMANDS.join("\n")}</code>
          </ScrollPre>
        </li>
        <li>
          Copy the template:
          <ScrollPre label="Command">
            <code>{SELF_HOSTING_ENV_COPY}</code>
          </ScrollPre>
          In <code>.env.local</code>, fill in these lines and leave the rest of the template empty:
          <ScrollPre label="Lines for .env.local">
            <code>{SELF_HOSTING_ENV_LINES.join("\n")}</code>
          </ScrollPre>
        </li>
        <li>
          Start it, then open <code>{SELF_HOSTING_APP_URL}</code>, create an account and chat:
          <ScrollPre label="Command">
            <code>{SELF_HOSTING_START_COMMAND}</code>
          </ScrollPre>
        </li>
      </ol>
      <p>
        The account lives in your own database, and there&apos;s no confirmation email there. A production build
        instead of development mode, Docker or a reverse proxy: that&apos;s all in the{" "}
        <a href={SELF_HOSTING_GUIDE_URL} target="_blank" rel="noopener noreferrer">
          full guide
        </a>{" "}
        (for Docker, see the section{" "}
        <a href={DOCKER_GUIDE_URL} target="_blank" rel="noopener noreferrer">
          With Docker
        </a>
        ).
      </p>

      <h2>What&apos;s different from promptprinter.app?</h2>
      <ul>
        <li>
          <code>SELF_HOSTED=1</code> switches on single-process mode. Every account chats on your model, without
          the limit of three free prompts and without needing its own key. An hourly limit per account remains.
        </li>
        <li>
          Anyone who signs up chats on your model. If your installation is on the internet, turn off sign-ups as
          soon as your own accounts are created.
        </li>
        <li>
          No human check when signing in and no contact form, as long as you don&apos;t configure the services
          for them. To run it on the internet, put TLS in front of it.
        </li>
        <li>
          How good the prompts are depends on the model. A model with a thinking mode (like qwen3) may show its
          thinking text in the chat; if so, use a model without a thinking mode or turn thinking off on the
          server.
        </li>
      </ul>

      <h2>Does it work without a database?</h2>
      <p>
        In the terminal, yes. The <code>promptprinter</code> program runs with <code>--local</code> without an
        account and without a database, straight against your Ollama. How to get and start it is under{" "}
        <Link href="/terminal">CLI</Link>.
      </p>

      <h2>What hasn&apos;t been tested?</h2>
      <p>
        The setup has been run through in the browser against a server that imitates Ollama&apos;s API, not
        against a real Ollama. How good Finn&apos;s prompts are with a small model on your computer hasn&apos;t
        been measured. If something goes wrong, report it as an{" "}
        <a href={`${REPO_URL}/issues`} target="_blank" rel="noopener noreferrer">
          issue on GitHub
        </a>
        .
      </p>
    </DocsShell>
  );
}
