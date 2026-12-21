// The commands of the /terminal page (headed "CLI" in the header), /mcp and the help /docs/terminal-and-mcp, in one place and read
// against the program in this repo's `cli/` (README, package.json: command `promptprinter`, entry the file promptprinter.mjs in the
// bin folder, Node 22 or newer, no dependencies; without an account `--local` with `--base-url`, `--model` and the key only in
// `PROMPTPRINTER_API_KEY`).
//
// The package lives on npm as `promptprinter`, all three show the installation from there. With NPM_PUBLISHED = false they show the
// installation from source, for example when the package has been withdrawn: nobody should install a foreign package of the same
// name because of these pages. Whoever flips the switch also updates `updated` of the article in shared/lib/docs-nav.ts; the tests
// next to it pin both states.

export const NPM_PUBLISHED = true;

export const CLI_REPO_URL = "https://github.com/BajKasum/PromptPrinter";
/** The program's folder in the repo, for the "on GitHub" link. */
export const CLI_SOURCE_URL = `${CLI_REPO_URL}/tree/main/cli`;
export const CLI_PACKAGE = "promptprinter";
export const CLI_NODE_MIN = 22;

/** The placeholder for the program's folder in the cloned repo. */
export const CLI_PATH_PLACEHOLDER = "/path/to/PromptPrinter/cli";

export type InstallStep = { title: string; body: string; code?: string };

export function cliInstallSteps(published: boolean = NPM_PUBLISHED): InstallStep[] {
  if (published) {
    return [
      {
        title: "Install",
        body: `Node ${CLI_NODE_MIN} or newer, then install it once, globally. Without installing, npx ${CLI_PACKAGE} works too.`,
        code: `npm install -g ${CLI_PACKAGE}`,
      },
      {
        title: "Start and sign in",
        body: "On the first start I show you a code. You open the address shown next to it, sign in and confirm the code. You never type a password into the terminal.",
        code: CLI_PACKAGE,
      },
      {
        title: "Get going",
        body: "Type /pp and your idea. I ask a quick question, then your prompt is there.",
        code: "/pp An invitation to our club's summer party",
      },
    ];
  }
  return [
    {
      title: "Download",
      body: `The program isn't on npm yet, so you get it straight from GitHub. You need Node ${CLI_NODE_MIN} or newer, nothing else.`,
      code: `git clone --depth 1 ${CLI_REPO_URL}.git\ncd PromptPrinter/cli`,
    },
    {
      title: "Start and sign in",
      body: "On the first start I show you a code. You open the address shown next to it, sign in and confirm the code. You never type a password into the terminal.",
      code: "node bin/promptprinter.mjs",
    },
    {
      title: "Get going",
      body: "Type /pp and your idea. I ask a quick question, then your prompt is there.",
      code: "/pp An invitation to our club's summer party",
    },
  ];
}

/** The command that starts the terminal app, depending on the state. */
export function cliStartCommand(published: boolean = NPM_PUBLISHED): string {
  return published ? CLI_PACKAGE : "node bin/promptprinter.mjs";
}

/** With `--local` without `--base-url`: Ollama on this machine, through OpenAI's chat interface. */
export const CLI_LOCAL_DEFAULT_BASE_URL = "http://localhost:11434/v1";

/**
 * The only way to give a key with `--local`: this environment variable. As an argument it would end up in the shell history and the
 * process list, so the program has no argument for it.
 */
export const CLI_LOCAL_KEY_ENV = "PROMPTPRINTER_API_KEY";

/** The free model the README in cli/ uses to show the way without an account. */
export const CLI_LOCAL_MODEL = "qwen3";

/**
 * Finn without an account (`--local`): on a model on your own machine or any server with OpenAI's chat interface. None of it goes
 * to PromptPrinter. The code comes from the installation above (cliInstallSteps).
 */
export function cliLocalSteps(published: boolean = NPM_PUBLISHED): InstallStep[] {
  const start = `${cliStartCommand(published)} --local`;
  return [
    {
      title: "Get a model",
      body: "Install Ollama and get a free model. It then runs on your own computer.",
      code: `ollama pull ${CLI_LOCAL_MODEL}`,
    },
    {
      title: "Start me without an account",
      body: `${published ? "After the installation above" : "In the folder from step 1 above"}, with --local. Without further options I talk to Ollama at ${CLI_LOCAL_DEFAULT_BASE_URL}. If it has exactly one model, I take that one; if it has several, you tell me which with --model.`,
      code: start,
    },
    {
      title: "Another server",
      body: `Any server with OpenAI's chat interface works too, LM Studio for example, with --base-url. If it needs a key, the key goes into the environment variable ${CLI_LOCAL_KEY_ENV}, never into an argument: there it would end up in your shell history.`,
      code: `${start} --base-url http://localhost:1234/v1`,
    },
  ];
}

/** What you type in the program. Same order as in the repo's README. */
export const CLI_COMMANDS = [
  { command: "/pp <idea>", body: "A new prompt: I ask a quick question, then I write it." },
  {
    command: "/pp --kontext <idea>",
    body: "I also read your project in the current folder. You see first what goes along, and nothing is sent until you confirm with y (j in German).",
  },
  { command: "/copy", body: "Copies the last prompt to the clipboard." },
  { command: "/save", body: "Saves the last prompt as a Markdown file in the current folder." },
  { command: "/an claude", body: "Hands the finished prompt to Claude Code." },
  { command: "/an codex", body: "Hands the finished prompt to Codex." },
] as const;

/** The tools the MCP server offers (`promptprinter mcp`, stdio). */
export const MCP_TOOLS = [
  {
    name: "create_prompt",
    body: "Your agent gives me an idea, I give back a finished prompt. If something important is missing, I say what.",
  },
  { name: "list_saved_prompts", body: "Shows the prompts you saved." },
  { name: "get_saved_prompt", body: "Fetches a saved prompt in full." },
] as const;

export type McpSetup = { claudeCode: string; claudeDesktop: string };

/** The setup in Claude Code (one command) and Claude Desktop (JSON), depending on the state. */
export function mcpSetup(published: boolean = NPM_PUBLISHED): McpSetup {
  if (published) {
    return {
      claudeCode: `claude mcp add ${CLI_PACKAGE} -- npx -y ${CLI_PACKAGE} mcp`,
      claudeDesktop: JSON.stringify(
        { mcpServers: { [CLI_PACKAGE]: { command: "npx", args: ["-y", CLI_PACKAGE, "mcp"] } } },
        null,
        2
      ),
    };
  }
  const entry = `${CLI_PATH_PLACEHOLDER}/bin/promptprinter.mjs`;
  return {
    claudeCode: `claude mcp add ${CLI_PACKAGE} -- node ${entry} mcp`,
    claudeDesktop: JSON.stringify(
      { mcpServers: { [CLI_PACKAGE]: { command: "node", args: [entry, "mcp"] } } },
      null,
      2
    ),
  };
}
