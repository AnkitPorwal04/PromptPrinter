import { ConfigError, isLocalHost } from "./config.mjs";
import { FINN_SYSTEM_PROMPT } from "./finn-prompt.mjs";
import { parseSse } from "./sse.mjs";
import { sanitize } from "./text.mjs";

// Without an account (`--local`): the program talks to a model itself, through OpenAI's chat interface
// (`/chat/completions`), which Ollama, LM Studio, llama.cpp, vLLM and OpenRouter all offer. Finn's rules come from
// finn-prompt.mjs; PromptPrinter is not involved.
export const DEFAULT_LOCAL_URL = "http://localhost:11434/v1";
const REQUEST_TIMEOUT_MS = 20_000;
// A model on the own machine first loads on the first turn and then reads Finn's rules, which takes minutes on a CPU.
// After that the chunks arrive in short intervals.
const IDLE_TIMEOUT_MS = 300_000;
const OPEN = "<think>";
const CLOSE = "</think>";

/** The endpoint did not answer (not running, wrong address, redirect). */
export class LocalUnreachableError extends Error {}

/** The endpoint refused, with an HTTP status. The text comes from a third party and is sanitised. */
export class LocalModelError extends Error {
  constructor(status, detail) {
    super(detail ? sanitize(detail) : `HTTP ${status}`);
    this.status = status;
  }
}

/**
 * Address, model and key from `--base-url`, `--model` and the environment. The key only from PROMPTPRINTER_API_KEY: as an
 * argument it would show up in shell history and the process list. https is required, http only on the own machine,
 * because a key often travels with the text.
 */
export function localSettings(flags = {}, env = process.env) {
  const raw = (flags.baseUrl ?? env.PROMPTPRINTER_BASE_URL ?? "").trim() || DEFAULT_LOCAL_URL;
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new ConfigError(`--base-url is not a valid address: ${sanitize(raw)}`);
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new ConfigError("--base-url takes no user, password, query or #. Put a key into PROMPTPRINTER_API_KEY.");
  }
  const onThisComputer = isLocalHost(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && onThisComputer)) {
    throw new ConfigError(`--base-url must use https (http only on this computer): ${sanitize(raw)}`);
  }
  return {
    baseUrl: `${url.origin}${url.pathname.replace(/\/+$/, "")}`,
    host: url.host,
    onThisComputer,
    model: (flags.model ?? env.PROMPTPRINTER_MODEL ?? "").trim() || null,
    apiKey: env.PROMPTPRINTER_API_KEY?.trim() || null,
  };
}

/**
 * `--local [--model <name>] [--base-url <address>]`, also as `--model=<name>`. Anything else (including `--api-key`) is an
 * error: null, and the caller shows the help.
 */
export function parseLocalArgs(args) {
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const eq = arg.indexOf("=");
    const name = eq === -1 ? arg : arg.slice(0, eq);
    if (name !== "--model" && name !== "--base-url") return null;
    const value = eq === -1 ? args[++i] : arg.slice(eq + 1);
    if (value === undefined || value.trim() === "" || value.startsWith("--")) return null;
    flags[name === "--model" ? "model" : "baseUrl"] = value;
  }
  return flags;
}

/**
 * Access to the endpoint. `redirect: "error"`: the request carries a key and Finn's whole history, both only for the
 * address the user named. Only this endpoint gets the key, and only if there is one.
 */
export function createLocalModel({ baseUrl, model = null, apiKey = null, version, fetch: doFetch = globalThis.fetch }) {
  const headers = { "user-agent": `promptprinter-cli/${version}` };
  if (apiKey) headers.authorization = `Bearer ${apiKey}`;

  async function send(method, path, { body, signal }) {
    try {
      return await doFetch(`${baseUrl}${path}`, {
        method,
        headers: body === undefined ? headers : { ...headers, "content-type": "application/json" },
        redirect: "error",
        body: body === undefined ? undefined : JSON.stringify(body),
        signal,
      });
    } catch (err) {
      if (err?.name === "AbortError" && signal?.aborted && signal.reason?.name !== "TimeoutError") throw err;
      throw new LocalUnreachableError(err?.message ?? "fetch failed", { cause: err });
    }
  }

  async function failure(res) {
    const text = await res.text().catch(() => "");
    let detail = text;
    try {
      const json = JSON.parse(text);
      const error = json?.error;
      detail = typeof error === "string" ? error : (error?.message ?? json?.detail ?? json?.message ?? text);
    } catch {
    }
    return new LocalModelError(res.status, String(detail).slice(0, 300));
  }

  return {
    baseUrl,
    model,
    /** Names of the models the endpoint offers. */
    async listModels() {
      const res = await send("GET", "/models", { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      if (!res.ok) throw await failure(res);
      const body = await res.json().catch(() => null);
      const list = Array.isArray(body?.data) ? body.data : [];
      return list
        .map((entry) => entry?.id)
        .filter((id) => typeof id === "string" && id.trim() !== "")
        .map((id) => sanitize(id));
    },
    /** Returns the response with the stream still open. A refusal throws before a word is read. */
    async chat(messages, signal) {
      const body = { model, stream: true, messages: [{ role: "system", content: FINN_SYSTEM_PROMPT }, ...messages] };
      const res = await send("POST", "/chat/completions", { body, signal });
      if (!res.ok) throw await failure(res);
      return res;
    },
  };
}

/** The named model, otherwise the only one the endpoint offers. With several, the user decides. */
export async function chooseModel(endpoint, settings) {
  if (settings.model) return { kind: "ok", model: settings.model };
  const models = await endpoint.listModels();
  if (models.length === 1) return { kind: "ok", model: models[0] };
  return models.length === 0 ? { kind: "none" } : { kind: "many", models };
}

// `finish_reason`, as in the main repo (server/llm/finish.ts): cut off, or stopped by the server (content filter, error).
// Anything else is a normal end.
const CUT_OFF = new Set(["length", "max_tokens", "model_length", "model_context_window_exceeded"]);
const STOPPED = new Set(["content_filter", "sensitive", "error", "network_error", "insufficient_system_resource"]);

const ending = (reason) => (reason && CUT_OFF.has(reason) ? { kind: "done", truncated: true } : { kind: "done" });

/**
 * Reads the `/chat/completions` stream: one `data: {json}` per chunk, `data: [DONE]` at the end. Only `content` is the
 * answer; thinking a server sends separately (`reasoning`) is dropped. Without `[DONE]`, a reported `finish_reason` counts
 * as the end, otherwise the connection dropped. A reason from `CUT_OFF` reports `truncated`, one from `STOPPED` is an error.
 */
export async function* readCompletion(stream) {
  let reason = null;
  for await (const { data } of parseSse(stream)) {
    if (data.trim() === "[DONE]") {
      yield ending(reason);
      return;
    }
    let json;
    try {
      json = JSON.parse(data);
    } catch {
      yield { kind: "invalid" };
      return;
    }
    if (json?.error) {
      const error = json.error;
      yield { kind: "error", detail: String(typeof error === "string" ? error : (error.message ?? "error")) };
      return;
    }
    const choice = Array.isArray(json?.choices) ? json.choices[0] : undefined;
    if (!choice) continue;
    const content = choice.delta?.content;
    if (typeof content === "string" && content !== "") yield { kind: "text", text: content };
    if (choice.finish_reason) {
      reason = String(choice.finish_reason).toLowerCase();
      if (STOPPED.has(reason)) {
        yield { kind: "error", detail: `finish_reason: ${reason}` };
        return;
      }
    }
  }
  yield reason ? ending(reason) : { kind: "dropped" };
}

/**
 * Thinking models (Qwen3, DeepSeek-R1) on some servers write their thinking as `<think>…</think>` before the answer.
 * That is not Finn's answer and does not go to the screen. The tag can arrive split across chunks, so the filter holds
 * back whatever could still become one.
 */
export function createThinkFilter() {
  let state = "start";
  let buffer = "";
  return {
    push(text) {
      buffer += text;
      for (;;) {
        if (state === "open") {
          const out = buffer;
          buffer = "";
          return out;
        }
        if (state === "start") {
          const trimmed = buffer.trimStart();
          if (OPEN.startsWith(trimmed)) return "";
          if (trimmed.startsWith(OPEN)) {
            buffer = trimmed.slice(OPEN.length);
            state = "thinking";
          } else {
            state = "open";
          }
          continue;
        }
        if (state === "thinking") {
          const end = buffer.indexOf(CLOSE);
          if (end === -1) {
            buffer = buffer.slice(-(CLOSE.length - 1));
            return "";
          }
          buffer = buffer.slice(end + CLOSE.length);
          state = "afterThinking";
          continue;
        }
        buffer = buffer.replace(/^\s+/, "");
        if (buffer === "") return "";
        state = "open";
      }
    },
    /** At the end: whatever was held back at the start and turned out not to be a tag is answer. */
    flush() {
      const out = state === "start" ? buffer : "";
      buffer = "";
      return out;
    },
  };
}

/**
 * A turn without an account, with the same results as `runTurn` in chat.mjs, plus `empty`: the model wrote nothing (or only
 * thought). Text is sanitised while reading and stays that way in the history.
 */
export async function runLocalTurn({ endpoint, conversation, text, onDelta, signal }) {
  const controller = new AbortController();
  const stop = () => controller.abort();
  signal?.addEventListener("abort", stop, { once: true });
  let idle;
  const arm = () => {
    clearTimeout(idle);
    idle = setTimeout(stop, IDLE_TIMEOUT_MS);
  };
  const filter = createThinkFilter();
  let reply = "";
  const emit = (raw) => {
    const clean = sanitize(raw);
    if (!clean) return;
    reply += clean;
    onDelta?.(clean);
  };

  try {
    arm();
    const response = await endpoint.chat(conversation.request(text).messages, controller.signal);
    for await (const part of readCompletion(response.body)) {
      arm();
      if (part.kind === "text") emit(filter.push(part.text));
      else if (part.kind === "invalid") return { kind: "protocol", text: reply };
      else if (part.kind === "error") return { kind: "error", text: reply, detail: sanitize(part.detail) };
      else if (part.kind === "dropped") return { kind: "dropped", text: reply };
      else {
        emit(filter.flush());
        if (!reply.trim()) return { kind: "empty", text: reply };
        conversation.commit(text, reply);
        return { kind: "done", text: reply, persistError: null, ...(part.truncated ? { truncated: true } : {}) };
      }
    }
    return { kind: "dropped", text: reply };
  } catch (err) {
    if (controller.signal.aborted) return { kind: signal?.aborted ? "stopped" : "dropped", text: reply };
    if (reply) return { kind: "dropped", text: reply };
    throw err;
  } finally {
    clearTimeout(idle);
    signal?.removeEventListener("abort", stop);
  }
}

/** Turns an endpoint refusal into a sentence that helps. */
export function describeLocalError(err, { t, settings }) {
  const url = settings.baseUrl;
  if (err instanceof LocalUnreachableError) {
    return t(url === DEFAULT_LOCAL_URL ? "localNoOllama" : "localUnreachable", { url });
  }
  if (err instanceof LocalModelError) {
    if (err.status === 401 || err.status === 403) return t("localAuth", { url });
    if (err.status === 404) return t("localNotFound", { url, model: settings.model ?? "?" });
    if (err.status === 429) return t("localRateLimited");
    return t("generic", { detail: err.message });
  }
  return t("generic", { detail: sanitize(String(err?.message ?? err)) });
}
