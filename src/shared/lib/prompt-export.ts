import { filledValue, findPlaceholders, mapPlaceholders, type PlaceholderFill } from "@/shared/lib/placeholders";
import { cutText } from "@/shared/lib/storable-text";

// Export of a saved prompt for developers: as a request to a model interface (JSON, curl, Python, JavaScript) or as a `.prompt.md`
// file with a YAML header. Pure, without network: the functions only build text.
//
// Placeholders: filled values go straight into the text. What stays empty becomes a variable in mustache notation (`{{name}}`)
// only here; Finn himself keeps writing square brackets that every AI understands even unfilled. Brackets marked as "no
// placeholder" stay literally.
//
// Roles: the default is the whole prompt in one message of the role `user`, as Finn writes it and as the trial run sends it. On
// request the first paragraph becomes the system message.
//
// Shapes of the interfaces, checked against the providers' docs:
// - OpenAI-compatible: POST {base}/chat/completions, `Authorization: Bearer`, { model, messages: [{ role, content }] }. The role
//   `system` is understood by all compatible servers (Ollama, LM Studio, vLLM, OpenRouter, Z.ai); OpenAI names `developer` as
//   successor for newer models.
// - Anthropic: POST https://api.anthropic.com/v1/messages, `x-api-key`, `anthropic-version`, { model, max_tokens, system, messages }.
// - Gemini: POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent, `x-goog-api-key`,
//   { systemInstruction: { parts }, contents: [{ role, parts: [{ text }] }] }.
// The key never stands in the code, only as an environment variable. The model stands as a visible placeholder MODEL_NAME.

export type ExportTarget = "openai" | "anthropic" | "gemini";
export type ExportCode = "curl" | "python" | "javascript";

export const MODEL_PLACEHOLDER = "MODEL_NAME";
export const ANTHROPIC_VERSION = "2026-10-21";
/** Upper limit of the answer that Anthropic requires; the other interfaces don't need one. */
export const ANTHROPIC_MAX_TOKENS = 4096;

/** The key's environment variable per target. */
export const KEY_ENV: Record<ExportTarget, string> = {
  openai: "OPENAI_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  gemini: "GEMINI_API_KEY",
};
/** OpenAI-compatible only: the server's address, default OpenAI itself. */
export const BASE_URL_ENV = "OPENAI_BASE_URL";
const OPENAI_BASE = "https://api.openai.com/v1";
const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models/";

export type PromptExportInput = {
  /** The saved prompt, with its square-bracket placeholders. */
  prompt: string;
  title: string;
  /** What is entered in the form; if missing, all placeholders become variables. */
  fill?: PlaceholderFill;
  /** The first paragraph becomes the system message (only if more text follows). */
  systemFromFirstParagraph?: boolean;
};

export type TemplateVariable = { name: string; label: string };

const GERMAN_LETTERS: Record<string, string> = { ä: "ae", ö: "oe", ü: "ue", ß: "ss", Ä: "Ae", Ö: "Oe", Ü: "Ue" };

function slug(text: string, separator: string): string {
  return text
    .replace(/[äöüßÄÖÜ]/g, (c) => GERMAN_LETTERS[c])
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, separator)
    .replace(new RegExp(`^${separator}+|${separator}+$`, "g"), "");
}

/** A placeholder's variable name: "[Name des Vermieters]" becomes `name_des_vermieters`. */
export function variableName(label: string): string {
  return slug(label, "_") || "wert";
}

/** The text with inserted values and `{{name}}` for every open placeholder, plus the list of variables. */
export function toTemplate(prompt: string, fill?: PlaceholderFill): { text: string; variables: TemplateVariable[] } {
  const values = fill?.values ?? {};
  const skipped = fill?.skipped ?? new Set<string>();
  const names = new Map<string, string>();
  const taken = new Set<string>();
  const variables: TemplateVariable[] = [];
  for (const p of findPlaceholders(prompt)) {
    if (skipped.has(p.key) || filledValue(p.key, values, skipped) !== null) continue;
    const base = variableName(p.label);
    let name = base;
    for (let n = 2; taken.has(name); n++) name = `${base}_${n}`;
    taken.add(name);
    names.set(p.key, name);
    variables.push({ name, label: p.label });
  }
  const text = mapPlaceholders(prompt, (p) => {
    const name = names.get(p.key);
    return name ? `{{${name}}}` : filledValue(p.key, values, skipped);
  });
  return { text, variables };
}

/** Splits off the first paragraph (up to the first blank line). Without a second paragraph everything stays in `user`. */
export function splitFirstParagraph(text: string): { system: string | null; user: string } {
  const match = /\n[ \t]*\n/.exec(text);
  if (!match) return { system: null, user: text };
  const system = text.slice(0, match.index).trim();
  const user = text.slice(match.index + match[0].length).trim();
  return system && user ? { system, user } : { system: null, user: text };
}

/** Does the prompt have more than one paragraph? Otherwise there is nothing that could become the system message. */
export function canSplitSystem(prompt: string): boolean {
  return splitFirstParagraph(prompt.trim()).system !== null;
}

function messagesOf(input: PromptExportInput): { system: string | null; user: string; variables: TemplateVariable[] } {
  const { text, variables } = toTemplate(input.prompt, input.fill);
  const parts = input.systemFromFirstParagraph ? splitFirstParagraph(text.trim()) : { system: null, user: text.trim() };
  return { ...parts, variables };
}

/** The body of the request to the target's interface. */
export function requestBody(target: ExportTarget, input: PromptExportInput): Record<string, unknown> {
  const { system, user } = messagesOf(input);
  if (target === "anthropic") {
    return {
      model: MODEL_PLACEHOLDER,
      max_tokens: ANTHROPIC_MAX_TOKENS,
      ...(system ? { system } : {}),
      messages: [{ role: "user", content: user }],
    };
  }
  if (target === "gemini") {
    return {
      ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
      contents: [{ role: "user", parts: [{ text: user }] }],
    };
  }
  return {
    model: MODEL_PLACEHOLDER,
    messages: [...(system ? [{ role: "system", content: system }] : []), { role: "user", content: user }],
  };
}

/** The request as JSON, indented. */
export function exportJson(target: ExportTarget, input: PromptExportInput): string {
  return JSON.stringify(requestBody(target, input), null, 2);
}

// Where the answer stands, per target, as a path for Python (keys) and JavaScript (dots).
const REPLY_PATH: Record<ExportTarget, (string | number)[]> = {
  openai: ["choices", 0, "message", "content"],
  anthropic: ["content", 0, "text"],
  gemini: ["candidates", 0, "content", "parts", 0, "text"],
};

function curl(target: ExportTarget, body: string): string {
  const head =
    target === "openai"
      ? [
          `curl "\${${BASE_URL_ENV}:-${OPENAI_BASE}}/chat/completions"`,
          `-H "Content-Type: application/json"`,
          `-H "Authorization: Bearer $${KEY_ENV.openai}"`,
        ]
      : target === "anthropic"
        ? [
            `curl ${ANTHROPIC_URL}`,
            `-H "content-type: application/json"`,
            `-H "x-api-key: $${KEY_ENV.anthropic}"`,
            `-H "anthropic-version: ${ANTHROPIC_VERSION}"`,
          ]
        : [
            `curl "${GEMINI_BASE}${MODEL_PLACEHOLDER}:generateContent"`,
            `-H "Content-Type: application/json"`,
            `-H "x-goog-api-key: $${KEY_ENV.gemini}"`,
          ];
  // The body comes as a here-document with a quoted end: the shell substitutes nothing in it, and a line consisting only of JSON
  // can't occur in indented JSON (every text stands in quotation marks there).
  return `${[...head, "--data-binary @- <<'JSON'"].join(" \\\n  ")}\n${body}\nJSON\n`;
}

function python(target: ExportTarget, body: string): string {
  const path = REPLY_PATH[target].map((k) => `[${JSON.stringify(k)}]`).join("");
  const url =
    target === "openai"
      ? `os.environ.get("${BASE_URL_ENV}", "${OPENAI_BASE}") + "/chat/completions"`
      : target === "anthropic"
        ? `"${ANTHROPIC_URL}"`
        : `"${GEMINI_BASE}" + MODEL + ":generateContent"`;
  const headers =
    target === "openai"
      ? [`"Content-Type": "application/json"`, `"Authorization": "Bearer " + os.environ.get("${KEY_ENV.openai}", "")`]
      : target === "anthropic"
        ? [
            `"content-type": "application/json"`,
            `"x-api-key": os.environ["${KEY_ENV.anthropic}"]`,
            `"anthropic-version": "${ANTHROPIC_VERSION}"`,
          ]
        : [`"Content-Type": "application/json"`, `"x-goog-api-key": os.environ["${KEY_ENV.gemini}"]`];
  return [
    "import json",
    "import os",
    "import urllib.request",
    "",
    ...(target === "gemini" ? [`MODEL = "${MODEL_PLACEHOLDER}"`, ""] : []),
    // Indented JSON is a valid Python literal here: the body contains only texts, numbers, lists and objects.
    `body = ${body}`,
    "",
    "request = urllib.request.Request(",
    `    ${url},`,
    `    data=json.dumps(body).encode("utf-8"),`,
    "    headers={",
    ...headers.map((h) => `        ${h},`),
    "    },",
    ")",
    "with urllib.request.urlopen(request) as response:",
    "    reply = json.load(response)",
    "",
    `print(reply${path})`,
    "",
  ].join("\n");
}

function javascript(target: ExportTarget, body: string): string {
  const path = REPLY_PATH[target].map((k) => (typeof k === "number" ? `[${k}]` : `.${k}`)).join("");
  const url =
    target === "openai"
      ? "`${process.env." + BASE_URL_ENV + ' ?? "' + OPENAI_BASE + '"}/chat/completions`'
      : target === "anthropic"
        ? `"${ANTHROPIC_URL}"`
        : "`" + GEMINI_BASE + "${MODEL}:generateContent`";
  const headers =
    target === "openai"
      ? [`"Content-Type": "application/json"`, "Authorization: `Bearer ${process.env." + KEY_ENV.openai + ' ?? ""}`']
      : target === "anthropic"
        ? [
            `"content-type": "application/json"`,
            `"x-api-key": process.env.${KEY_ENV.anthropic}`,
            `"anthropic-version": "${ANTHROPIC_VERSION}"`,
          ]
        : [`"Content-Type": "application/json"`, `"x-goog-api-key": process.env.${KEY_ENV.gemini}`];
  return [
    ...(target === "gemini" ? [`const MODEL = "${MODEL_PLACEHOLDER}";`, ""] : []),
    `const body = ${body};`,
    "",
    `const response = await fetch(${url}, {`,
    `  method: "POST",`,
    "  headers: {",
    ...headers.map((h) => `    ${h},`),
    "  },",
    "  body: JSON.stringify(body),",
    "});",
    "if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);",
    "const reply = await response.json();",
    `console.log(reply${path});`,
    "",
  ].join("\n");
}

/** A finished call of the interface: curl, Python (standard library only) or JavaScript (fetch, ES module). */
export function exportCode(target: ExportTarget, code: ExportCode, input: PromptExportInput): string {
  const indent = code === "python" ? 4 : 2;
  const body = JSON.stringify(requestBody(target, input), null, indent);
  if (code === "curl") return curl(target, body);
  return code === "python" ? python(target, body) : javascript(target, body);
}

// Without quotes YAML reads these as a truth value, as nothing or as a number.
const NOT_PLAIN_IN_YAML = /^(?:true|false|yes|no|on|off|y|n|null|\d.*)$/;
const yamlName = (name: string) => (NOT_PLAIN_IN_YAML.test(name) ? JSON.stringify(name) : name);

/**
 * The `.prompt.md` file: YAML header with title, notation of the variables, the list of variables and (if chosen) the system
 * message, below it the prompt. Texts in the header stand as a JSON string that YAML reads literally. Like every downloaded file it
 * is marked as AI-generated (shared/lib/ai-marker.ts), here in the header, because a comment before the header would make it
 * unusable for most readers.
 */
export function exportPromptFile(input: PromptExportInput): string {
  const { system, user, variables } = messagesOf(input);
  const head = [
    "---",
    `title: ${JSON.stringify(input.title)}`,
    "template: mustache",
    variables.length === 0 ? "variables: []" : "variables:",
    ...variables.flatMap((v) => [`  - name: ${yamlName(v.name)}`, `    description: ${JSON.stringify(v.label)}`]),
    ...(system ? [`system: ${JSON.stringify(system)}`] : []),
    "ai_generated: true",
    'generator: "PromptPrinter (Finn)"',
    "---",
  ];
  return `${head.join("\n")}\n\n${user}\n`;
}

/** File name from the title: "Brief an den Vermieter" becomes `brief-an-den-vermieter.prompt.md`. */
export function promptFileName(title: string): string {
  const base = cutText(slug(title, "-"), 60).replace(/-+$/, "");
  return `${base || "prompt"}.prompt.md`;
}
