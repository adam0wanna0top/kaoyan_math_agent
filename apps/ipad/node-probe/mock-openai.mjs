// Minimal OpenAI-compatible /chat/completions SSE mock for the V2 probe.
// Turn 1 streams a tool call to `add`; turn 2 streams a text answer.
import http from "node:http";
const port = Number(process.argv[2] ?? 18765);
const sse = (res, chunks) => {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  let i = 0;
  const tick = () => {
    if (i < chunks.length) { res.write(`data: ${JSON.stringify(chunks[i++])}\n\n`); setTimeout(tick, 40); }
    else { res.end("data: [DONE]\n\n"); }
  };
  tick();
};
const chunk = (delta, finish = null) => ({ id: "mock", object: "chat.completion.chunk", created: 0, model: "deepseek-flash", choices: [{ index: 0, delta, finish_reason: finish }] });
http.createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    let tools = "";
    try {
      const names = (JSON.parse(body || "{}").tools ?? []).map((t) => t.function?.name ?? t.name);
      if (names.length) tools = ` tools=${names.join(",")}`;
    } catch {}
    console.log(new Date().toISOString(), req.method, req.url, body.length, "bytes" + tools);
    if (req.url.endsWith("/models")) {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ object: "list", data: [{ id: "mock-chat", object: "model", owned_by: "mock" }] }));
    }
    if (!req.url.endsWith("/chat/completions")) { res.writeHead(404); return res.end(); }
    const json = JSON.parse(body || "{}");
    const hasToolResult = (json.messages ?? []).some((m) => m.role === "tool");
    const offersAdd = (json.tools ?? []).some((t) => t.function?.name === "add");
    if (req.url.endsWith("/models")) return;
    if (!offersAdd) {
      // Plain chat (e.g. the full PI-Desktop agent): stream a fixed answer.
      const reply = ["你好！", "这是本机", "模拟模型", "的流式回复，", "用于验证 ", "iPad 界面 → 桥 → ", "agent → 模型 ", "整条链路。"];
      return sse(res, [chunk({ role: "assistant", content: "" }), ...reply.map((w) => chunk({ content: w })), chunk({}, "stop")]);
    }
    if (!hasToolResult) {
      sse(res, [
        chunk({ role: "assistant", content: "" }),
        chunk({ tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: "add", arguments: "" } }] }),
        chunk({ tool_calls: [{ index: 0, function: { arguments: "{\"a\":2," } }] }),
        chunk({ tool_calls: [{ index: 0, function: { arguments: "\"b\":3}" } }] }),
        chunk({}, "tool_calls"),
      ]);
    } else {
      const words = ["2 ", "+ ", "3 ", "equals ", "5."];
      sse(res, [chunk({ role: "assistant", content: "" }), ...words.map((w) => chunk({ content: w })), chunk({}, "stop")]);
    }
  });
}).listen(port, "127.0.0.1", () => console.log("mock listening", port));
