import type { Metadata } from "next";
import Link from "next/link";
import { DocsShell } from "@/features/marketing/components/docs-shell";
import { docBySlug } from "@/shared/lib/docs-nav";
import { ScrollPre } from "@/shared/ui/scroll-region";
import { docMetadata } from "@/features/marketing/lib/article-metadata";
import {
  CLI_NODE_MIN,
  CLI_PACKAGE,
  CLI_SOURCE_URL,
  NPM_PUBLISHED,
  cliInstallSteps,
  cliStartCommand,
  mcpSetup,
} from "@/features/marketing/lib/terminal-data";

const doc = docBySlug("terminal-and-mcp")!;

export const metadata: Metadata = docMetadata(doc);

// Commands, address and MCP setup come from terminal-data.ts like on /terminal and /mcp, the NPM_PUBLISHED switch there turns all
// three pages over together. When it flips, this article's text changes, which calls for `updated` in docs-nav.ts. The commands in
// the program have the same name in every language (/pp --kontext, /an); only the confirmation depends on the program's language:
// j in German, y in English (cli/src/messages.mjs).
export default function Page() {
  const start = cliStartCommand(NPM_PUBLISHED);
  const setup = mcpSetup(NPM_PUBLISHED);
  // The first step fetches the program, then the command that starts it.
  const install = `${cliInstallSteps(NPM_PUBLISHED)[0].code}\n${start}`;

  return (
    <DocsShell
      slug={doc.slug}
      title="Terminal and MCP"
      intro="PromptPrinter also comes as a terminal app. You sign it in once in your browser, without typing a password, and then write your prompts right on the command line or let another AI fetch them."
    >
      <h2>What do I need?</h2>
      <p>
        Node {CLI_NODE_MIN} or newer and a PromptPrinter account. The program is called <code>{CLI_PACKAGE}</code>{" "}
        and has no other dependencies.{" "}
        {NPM_PUBLISHED ? (
          <>
            The source code is on{" "}
            <a href={CLI_SOURCE_URL} target="_blank" rel="noopener noreferrer">
              GitHub
            </a>
            . You install it once globally; without installing, it also works with <code>npx {CLI_PACKAGE}</code>:
          </>
        ) : (
          <>
            It isn&apos;t on npm yet, so you get it from{" "}
            <a href={CLI_SOURCE_URL} target="_blank" rel="noopener noreferrer">
              GitHub
            </a>
            :
          </>
        )}
      </p>
      <ScrollPre label="Command">
        <code>{install}</code>
      </ScrollPre>
      <p>
        On the Free plan, the terminal works like the browser: after the three free prompts, you chat only with{" "}
        <Link href="/docs/api-keys">your own API key</Link>. You add it in{" "}
        <Link href="/settings">Settings</Link> in your browser, and the terminal never knows it: the server uses
        it for you.
      </p>

      <h2>How do I sign in the terminal?</h2>
      <ol>
        <li>
          You start the program. It asks the server for a code and shows it: eight characters, for
          example <code>BCDF-GHJK</code>. Along with it, it sends the device&apos;s name.
        </li>
        <li>
          In your browser, signed in, you open the page <code>/cli</code> and type in the code.
        </li>
        <li>
          The page shows the device name, the time, the address, the approximate location and the program of the
          request. The terminal picks the name itself, but not the address. If the request comes from a different
          address than your browser, the page says so. You confirm or deny.
        </li>
        <li>
          The terminal then collects its own sign-in, once. The code is valid for ten minutes and only once.
          You never type a password into the terminal.
        </li>
      </ol>

      <h2>When do I confirm?</h2>
      <p>
        Only if you&apos;ve just started the command in the terminal yourself. Anyone who sends you a code and
        asks you to confirm it wants to sign in to your account. That&apos;s why the code is never in a link you
        could click: you type it in, so that you only confirm it when it&apos;s on your own screen.
      </p>

      <h2>What do I type in the program?</h2>
      <ul>
        <li>
          <code>/pp &lt;idea&gt;</code>: a new prompt. As in the browser chat, a short question comes first,
          then the finished prompt.
        </li>
        <li>
          <code>/pp --kontext &lt;idea&gt;</code>: the program also reads the project in the current folder. You
          see beforehand what goes along and where to, and only typing <code>j</code> sends it (<code>y</code>{" "}
          when the program runs in English).
        </li>
        <li>
          <code>/copy</code>: copies the latest prompt to the clipboard.
        </li>
        <li>
          <code>/save [file]</code>: saves the latest prompt as a Markdown file in the current folder. Without a
          name, it&apos;s called <code>prompt-</code> plus the date and time, and the program never overwrites an
          existing file. This doesn&apos;t put it in your <Link href="/docs/saved-prompts">saved prompts</Link>;
          you save it there in the browser, where the conversation is too.
        </li>
        <li>
          <code>/an claude</code> and <code>/an codex</code>: start Claude Code or Codex in the same terminal,
          with the finished prompt as the first message. This only works if that program is installed on your
          computer.
        </li>
      </ul>
      <p>A conversation from the terminal then also shows up in your chats in the browser.</p>

      <h2>How do I use PromptPrinter over MCP?</h2>
      <p>
        With <code>{start} mcp</code>, the program runs as an MCP server over standard input and output.
        Another AI, for example Claude Code or Claude Desktop, then gets three tools:
      </p>
      <ul>
        <li>
          <code>create_prompt</code>: turns an idea into a finished prompt. If something important is missing,
          the answer says what.
        </li>
        <li>
          <code>list_saved_prompts</code>: shows your saved prompts, newest first, optionally filtered by a
          search term.
        </li>
        <li>
          <code>get_saved_prompt</code>: fetches a saved prompt in full.
        </li>
      </ul>
      <p>
        Before that, start the program once normally and sign it in: the MCP server uses the same sign-in
        and doesn&apos;t ask for a code itself. In Claude Code, you set it up with one command
        {NPM_PUBLISHED ? ":" : "; replace the path with the folder you cloned the repo into:"}
      </p>
      <ScrollPre label="Command">
        <code>{setup.claudeCode}</code>
      </ScrollPre>
      <p>
        In Claude Desktop, you add it to the file <code>claude_desktop_config.json</code>:
      </p>
      <ScrollPre label="claude_desktop_config.json">
        <code>{setup.claudeDesktop}</code>
      </ScrollPre>

      <h2>What is the terminal allowed to do?</h2>
      <p>
        It uses the same account as your browser, with the same limits: your plan, the limits and your consent
        to the transfer to Z.ai are the same as in the browser chat. Over MCP it reads your saved prompts; it
        can&apos;t change or delete them.
      </p>

      <h2>How do I sign a terminal out?</h2>
      <p>
        With <code>{start} logout</code>
        {NPM_PUBLISHED ? "" : " in the program's folder"} or in{" "}
        <Link href="/settings#terminals">Settings</Link>: it lists all signed-in terminals with name and date,
        and you sign out each one individually. Both end only that one device; your browser and your other
        devices stay signed in.
      </p>
      <p>
        <strong>Signing out in the account menu ends every session of your account, including all terminals.</strong>{" "}
        If you delete your account, every terminal sign-in also becomes invalid immediately.
      </p>

      <h2>What changes with a second factor?</h2>
      <p>
        Signing in a terminal then requires the code from your authenticator app. The terminal itself
        doesn&apos;t ask for it, and its sign-in can neither change your password nor sign in more terminals.
        Every new sign-in in the browser with the second factor signs out your terminals: that&apos;s how the
        sign-in service works, and you sign them in again afterwards.
      </p>

      <h2>How long does a terminal stay signed in?</h2>
      <p>
        30 days at most. After that, you sign it in again with a new code. The period can&apos;t be extended,
        not even by using it.
      </p>

      <h2>What risks remain?</h2>
      <p>
        A terminal&apos;s sign-in is stored on the computer where you issued it. It&apos;s worth as much as your
        browser: anyone with access to that file can chat as you and read your chats, projects and saved
        prompts until you sign the terminal out, the 30 days are up or you delete your account. The same goes
        for any AI you give the MCP server to. After signing out, an access token that was already issued stays
        valid with the database service for up to an hour. Sign a terminal out when you hand the computer on.
      </p>

      <h2>What does PromptPrinter store for this?</h2>
      <p>
        For the sign-in, a short request with the device name, address, approximate location, program, the
        times and the outcome (confirmed, denied, collected). The code the terminal uses to collect its sign-in
        is only stored as a hash. A request is deleted at the latest one day after it expires. For each
        signed-in terminal, the device name and times are kept until it&apos;s signed out or has expired. That a
        terminal was signed in or out is recorded in the security log, without the device name. More in the{" "}
        <Link href="/privacy">privacy policy</Link>.
      </p>
    </DocsShell>
  );
}
