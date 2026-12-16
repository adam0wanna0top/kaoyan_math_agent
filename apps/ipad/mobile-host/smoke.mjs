// Drive a PI-Desktop host through the web bridge the way the renderer does:
// add a model provider, create a session, send a prompt, wait for the reply,
// then read the session back. Works against any bridge (Mac dev app, headless
// host on the Mac, or the host inside the iPad app).
//
// Usage: node smoke.mjs [ws://127.0.0.1:18767] [modelBaseUrl] [--reuse]
//   --reuse  skip provider/session creation and only list sessions (checks
//            that state survived a restart)
const bridge = process.argv[2] ?? "ws://127.0.0.1:18767";
const baseUrl = process.argv[3] ?? "http://127.0.0.1:18765/v1";
const reuse = process.argv.includes("--reuse");
const P = "pi-desktop/";

const ws = new WebSocket(bridge);
let nextId = 1;
const pending = new Map();
const events = [];
ws.addEventListener("message", (m) => {
  const frame = JSON.parse(String(m.data));
  if (frame.type === "result") pending.get(frame.id)?.(frame.result);
  else if (frame.type === "event") events.push(frame);
});
await new Promise((resolve, reject) => {
  ws.addEventListener("open", resolve);
  ws.addEventListener("error", () => reject(new Error(`cannot connect ${bridge}`)));
});

async function call(channel, ...args) {
  const id = nextId++;
  const result = await new Promise((resolve) => {
    pending.set(id, resolve);
    ws.send(JSON.stringify({ type: "invoke", id, channel: P + channel, args }));
  });
  if (result && result.ok === false) throw new Error(`${channel}: ${JSON.stringify(result.error)}`);
  return result && "data" in result ? result.data : result;
}
const step = (name, value) => console.log(`✓ ${name}`, value === undefined ? "" : JSON.stringify(value).slice(0, 300));

const health = await call("app/health");
step("app/health", health);

if (reuse) {
  const { sessions } = await call("session/list");
  step("session/list", sessions.map((s) => ({ id: s.id, title: s.title })));
  const providers = await call("providers/list");
  step("providers/list", providers.providers.map((p) => p.name));
  ws.close();
  process.exit(sessions.length > 0 ? 0 : 1);
}

const { provider } = await call("providers/create", {
  name: "Mock",
  type: "openai_compatible",
  baseUrl,
  secretValue: "mock-local-test",
  models: [{ id: "mock-chat", contextWindow: 32000, maxTokens: 4096 }],
});
step("providers/create", { id: provider.id, name: provider.name });

const { session } = await call("session/create", { providerId: provider.id, modelId: "mock-chat", title: "smoke" });
step("session/create", { id: session.id, providerId: session.providerId, modelId: session.modelId });

const t0 = Date.now();
const prompt = await call("agent/prompt", { sessionId: session.id, content: "hello from smoke test" });
step("agent/prompt", prompt);

const deadline = Date.now() + 20000;
const kinds = () => events.filter((e) => /agent\/event/.test(e.channel)).map((e) => e.payload?.type ?? e.payload?.event?.type ?? e.payload?.kind);
const done = () => kinds().some((k) => /agent_end|turn_end|done|idle/.test(String(k)));
while (!done() && Date.now() < deadline) await new Promise((r) => setTimeout(r, 200));
const channels = [...new Set(events.map((e) => e.channel))];
step(`events after ${Date.now() - t0} ms`, { count: events.length, channels, kinds: [...new Set(kinds())] });

const detail = await call("session/get", session.id);
const messages = (detail?.messages ?? detail?.session?.messages ?? []).map((m) => ({
  role: m.role,
  text: JSON.stringify(m.content ?? m.text ?? m.parts ?? "").slice(0, 120),
}));
step("session/get messages", messages);
ws.close();
process.exit(messages.some((m) => m.role === "assistant") ? 0 : 1);
