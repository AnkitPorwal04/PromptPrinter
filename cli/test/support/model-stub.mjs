import { createServer } from "node:http";

// A model server with OpenAI's chat interface, as Ollama, LM Studio or OpenRouter offer it: GET /v1/models and
// POST /v1/chat/completions with a stream. Real HTTP, so fetch and the stream really run. Tests set `state` and read
// what arrived in `requests`.
export async function startModelStub(overrides = {}) {
  const state = {
    models: ["finn-test"],
    replies: [],
    modelsStatus: null,
    chatStatus: null,
    chatBody: null,
    redirect: null,
    ...overrides,
  };
  const requests = [];

  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const text = Buffer.concat(chunks).toString("utf8");
    requests.push({ method: req.method, url: req.url, headers: req.headers, body: text ? JSON.parse(text) : undefined });
    const send = (status, payload) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(payload));
    };

    if (state.redirect) {
      res.writeHead(302, { location: state.redirect });
      res.end();
      return;
    }
    if (req.method === "GET" && req.url === "/v1/models") {
      if (state.modelsStatus) return send(state.modelsStatus, { error: { message: "nope" } });
      return send(200, { object: "list", data: state.models.map((id) => ({ id, object: "model" })) });
    }
    if (req.method === "POST" && req.url === "/v1/chat/completions") {
      if (state.chatStatus) return send(state.chatStatus, state.chatBody ?? { error: { message: "nope" } });
      const reply = state.replies.length > 1 ? state.replies.shift() : (state.replies[0] ?? completion(["Hallo"]));
      res.writeHead(200, { "content-type": "text/event-stream" });
      for (const part of reply.raw) {
        res.write(part);
        await new Promise((resolve) => setTimeout(resolve, 1));
      }
      if (reply.hang) return;
      res.end();
      return;
    }
    send(404, { error: { message: "not found" } });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  return {
    origin,
    url: `${origin}/v1`,
    state,
    requests,
    chats: () => requests.filter((r) => r.url === "/v1/chat/completions"),
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(resolve);
      }),
  };
}

/** A chunk of the stream, as OpenAI-compatible servers send it. */
export function chunk(delta, finishReason = null) {
  return `data: ${JSON.stringify({ object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason: finishReason }] })}\n\n`;
}

/** A whole answer: role, text in chunks, end with finish_reason and [DONE]. */
export function completion(parts, { done = true } = {}) {
  return {
    raw: [
      chunk({ role: "assistant", content: "" }),
      ...parts.map((content) => chunk({ content })),
      chunk({}, "stop"),
      ...(done ? ["data: [DONE]\n\n"] : []),
    ],
  };
}
