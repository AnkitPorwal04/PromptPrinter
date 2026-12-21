// The commands of the help article "Self-hosting" (/docs/self-hosting), the short version of docs/SETUP.md, section "Self-hosting".
// Every line here stands there verbatim, self-hosting.test.ts compares both: if the guide changes, the article stands out instead
// of quietly showing an old command. Exceptions are the placeholders in angle brackets.

/** The guide's free model; Ollama then listens on http://localhost:11434. */
export const SELF_HOSTING_MODEL_COMMAND = "ollama pull qwen3";

/** Get the code, install dependencies, start the local database (Supabase stack) and show its keys. */
export const SELF_HOSTING_SETUP_COMMANDS = [
  "git clone https://github.com/BajKasum/PromptPrinter.git",
  "cd PromptPrinter",
  "npm ci",
  "npx --yes supabase@2.119.0 start",
  "npx --yes supabase@2.119.0 status -o env",
] as const;

/** Die Vorlage kopieren. */
export const SELF_HOSTING_ENV_COPY = "cp .env.example .env.local";

/** What belongs in `.env.local`; the other lines of the template stay empty. */
export const SELF_HOSTING_ENV_LINES = [
  "SELF_HOSTED=1",
  "NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY=<ANON_KEY from supabase status>",
  "SUPABASE_SERVICE_ROLE_KEY=<SERVICE_ROLE_KEY from supabase status>",
  "NEXT_PUBLIC_APP_URL=http://localhost:3000",
  `API_KEY_ENCRYPTION_SECRET=<output of: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))">`,
  "LLM_BASE_URL=http://localhost:11434/v1",
  "LLM_MODEL=qwen3",
] as const;

/** Start, in development with hot reload. */
export const SELF_HOSTING_START_COMMAND = "npm run dev";

/** The app's address after the start. */
export const SELF_HOSTING_APP_URL = "http://localhost:3000";
