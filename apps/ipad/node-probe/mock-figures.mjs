// 「活的图」用的模拟老师：按题返回 9 道验收题的样例图，用来在模拟器里走通
// 出图、拖动、带图、重画、画不出来这几条路。图是人写的，不代表真实模型的水平。
//
//   node apps/ipad/node-probe/mock-figures.mjs 18765
//
// 学生的话里有“第 1 题”～“第 9 题”就给对应的图；“图不对”重画上一张；
// “坏图”给一张画不出来的；其余的话把带来的图的状态念一遍。
import http from "node:http";
import { SYLLABUS_FIGURES } from "../../desktop/test/fixtures/study-figures.mjs";

const port = Number(process.argv[2] ?? 18765);
const names = Object.keys(SYLLABUS_FIGURES);
let last = names[0];

const withFigure = (before, source, after = "动手试一试，看看会怎么变。") =>
  `${before}\n\n[[图]]\n\n${after}\n\n[[按钮: 懂了，继续 | 没懂 | 为什么？]]\n\n\`\`\`figure\n${source}\n\`\`\``;

function answer(messages) {
  const users = messages.filter((m) => m.role === "user");
  const content = users.at(-1)?.content ?? "";
  const full = typeof content === "string" ? content : content.map((part) => part.text ?? "").join("\n");
  const said = full.split("</study-context>").at(-1).trim();
  const [, context = ""] = /<study-context[^>]*>([\s\S]*?)<\/study-context>/.exec(full) ?? [];
  if (/kind="figure-failed"/.test(full)) return "换成文字说：把 $x=1$ 代进去，两边都等于 $1$，所以交点是 $(1,1)$。\n\n[[按钮: 懂了，继续 | 没懂]]";
  const number = Number(/第\s*([1-9])\s*题/.exec(said)?.[1]);
  if (number) {
    last = names[number - 1];
    return withFigure(`第 ${number} 题，我们看着图说。`, SYLLABUS_FIGURES[last]);
  }
  if (said.includes("图不对")) return withFigure("你说得对，我重画了一张。", SYLLABUS_FIGURES[last].replace("{", '{"redraw": true,'));
  if (said.includes("坏图")) return withFigure("看这张图。", '{"kind":"plane","items":[{"type":"curve","y":"画不出来("}]}');
  const seen = /学生动过你画的图[\s\S]*/.exec(context)?.[0];
  return `${seen ? `我看到你带来的图了：\n\n${seen}` : "这次你没有带图。"}\n\n[[按钮: 懂了，继续 | 没懂]]`;
}

const chunk = (delta, finish = null) => ({ id: "mock", object: "chat.completion.chunk", created: 0, model: "mock-chat", choices: [{ index: 0, delta, finish_reason: finish }] });

http
  .createServer((req, res) => {
    let body = "";
    req.on("data", (data) => {
      body += data;
    });
    req.on("end", () => {
      if (req.url.endsWith("/models")) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ object: "list", data: [{ id: "mock-chat", object: "model", owned_by: "mock" }] }));
        return;
      }
      if (!req.url.endsWith("/chat/completions")) {
        res.writeHead(404);
        res.end();
        return;
      }
      const { messages = [] } = JSON.parse(body || "{}");
      const text = answer(messages);
      console.log(`回答 ${text.length} 字：${text.slice(0, 40).replace(/\n/g, " ")}`);
      const parts = text.match(/[\s\S]{1,12}/g);
      const chunks = [chunk({ role: "assistant", content: "" }), ...parts.map((part) => chunk({ content: part })), chunk({}, "stop")];
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
      const tick = () => {
        const next = chunks.shift();
        if (!next) return res.end("data: [DONE]\n\n");
        res.write(`data: ${JSON.stringify(next)}\n\n`);
        setTimeout(tick, 15);
      };
      tick();
    });
  })
  .listen(port, "127.0.0.1", () => console.log("模拟老师在听", port));
