import { Agent } from "@earendil-works/pi-agent-core";
import { createModels } from "@earendil-works/pi-ai";
import { deepseekProvider } from "@earendil-works/pi-ai/providers/deepseek";

export async function runAgent({ baseUrl, apiKey, onEvent }) {
  if (apiKey) process.env.DEEPSEEK_API_KEY = apiKey;
  else process.env.DEEPSEEK_API_KEY = "mock-key";
  const models = createModels();
  models.setProvider(deepseekProvider());
  const base = models.getModel("deepseek", "deepseek-flash");
  if (!base) throw new Error("deepseek-flash not in catalog");
  const model = baseUrl ? { ...base, baseUrl } : base;

  const addTool = {
    name: "add",
    label: "Add",
    description: "Add two numbers and return the sum.",
    parameters: { type: "object", properties: { a: { type: "number" }, b: { type: "number" } }, required: ["a", "b"] },
    execute: async (_id, params) => ({ content: [{ type: "text", text: String(params.a + params.b) }], details: {} }),
  };

  const agent = new Agent({
    initialState: { systemPrompt: "You are a math tutor. Use the add tool for arithmetic.", model, tools: [addTool] },
    streamFn: models.streamSimple.bind(models),
  });
  const t0 = performance.now();
  let firstDeltaMs = null;
  let deltas = 0;
  let text = "";
  const toolCalls = [];
  agent.subscribe((event) => {
    if (event.type === "message_update" && event.assistantMessageEvent.type === "text_delta") {
      deltas += 1;
      text += event.assistantMessageEvent.delta;
      if (firstDeltaMs === null) firstDeltaMs = Math.round(performance.now() - t0);
    }
    if (event.type === "tool_execution_end") toolCalls.push(event.toolName ?? "tool");
    if (["agent_start", "turn_start", "turn_end", "tool_execution_start", "tool_execution_end", "agent_end"].includes(event.type)) {
      onEvent({ type: event.type, atMs: Math.round(performance.now() - t0) });
    }
  });
  await agent.prompt("What is 2 + 3? Use the tool, then answer in one short sentence.");
  const last = agent.state.messages.at(-1);
  return {
    baseUrl: model.baseUrl,
    textDeltas: deltas,
    firstTextDeltaMs: firstDeltaMs,
    totalMs: Math.round(performance.now() - t0),
    toolCalls,
    finalText: text,
    stopReason: last?.stopReason,
    errorMessage: last?.errorMessage,
  };
}
