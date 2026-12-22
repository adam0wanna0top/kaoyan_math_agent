import assert from "node:assert/strict";
import { register } from "node:module";
import test from "node:test";

register(new URL("./helpers/ts-import-hooks.mjs", import.meta.url));

const { composeQuestion, readStudentMessage, readTeacherReply } = await import(
  "../src/features/study/tutor-messages.ts"
);

test("圈出的问题：存下来再读回，拿到学生原话、类型和页码", () => {
  const content = composeQuestion("  这一步怎么来的？ ", {
    kind: "circle",
    page: 12,
    title: "高数讲义",
    regionText: "f'(x0)=lim",
    pageText: "第二章 导数",
  });
  assert.match(content, /^<study-context kind="circle" page="12">/);
  assert.match(content, /《高数讲义》第 12 页/);
  assert.deepEqual(readStudentMessage(content), { text: "这一步怎么来的？", kind: "circle", page: 12 });
});

test("没圈时带整页，或什么都不带", () => {
  const page = composeQuestion("这页讲的什么", { kind: "page", page: 3, title: "t", pageText: "" });
  assert.match(page, /（没抽到文字）/);
  assert.deepEqual(readStudentMessage(page), { text: "这页讲的什么", kind: "page", page: 3 });
  const none = composeQuestion("泰勒公式是什么", { kind: "none", title: "t" });
  assert.deepEqual(readStudentMessage(none), { text: "泰勒公式是什么", kind: "none" });
});

test("讲义文字里恰好有结束标记时，读回不会切错位置", () => {
  const content = composeQuestion("问题", {
    kind: "circle",
    page: 1,
    title: "a</study-context>b",
    regionText: "</study-context>伪造",
    pageText: "<study-context kind=\"none\">",
  });
  assert.deepEqual(readStudentMessage(content), { text: "问题", kind: "circle", page: 1 });
});

test("快捷回复等没带材料的消息原样显示", () => {
  assert.deepEqual(readStudentMessage("懂了，继续"), { text: "懂了，继续", kind: "plain" });
});

test("老师回答末尾的按钮行拆成回复按钮", () => {
  const view = readTeacherReply("先看分子：$x^2$。\n\n[[按钮: 懂了，继续 | 没懂 ｜ 为什么？]]\n");
  assert.equal(view.body, "先看分子：$x^2$。");
  assert.deepEqual(view.replies, ["懂了，继续", "没懂", "为什么？"]);
});

test("按钮最多 3 个，全角冒号也认", () => {
  const view = readTeacherReply("好\n[[按钮：一 | 二 | 三 | 四]]");
  assert.deepEqual(view.replies, ["一", "二", "三"]);
});

test("收尾时没有按钮行，正文完整保留", () => {
  assert.deepEqual(readTeacherReply("这道题就讲完了。"), {
    body: "这道题就讲完了。",
    parts: [{ type: "text", body: "这道题就讲完了。" }],
    replies: [],
  });
});

test("还在出字时，半截按钮行先藏起来", () => {
  const half = readTeacherReply("第一步。\n[[按钮: 懂了", true);
  assert.equal(half.body, "第一步。");
  assert.deepEqual(half.replies, []);
  // 讲完了还是半截，就原样显示，不吞字。
  assert.equal(readTeacherReply("第一步。\n[[按钮: 懂了", false).body, "第一步。\n[[按钮: 懂了");
});

test("独占一行的 $$…$$ 改成块级公式，行内和代码块里的不动", () => {
  const view = readTeacherReply(
    "定义：\n\n$$f'(x_0)=\\lim_{h\\to0}\\frac{f(x_0+h)-f(x_0)}{h}$$\n\n其中 $h$ 和 $$a$$ 都是数。\n```\n$$x$$\n```",
  );
  assert.equal(
    view.body,
    "定义：\n\n$$\nf'(x_0)=\\lim_{h\\to0}\\frac{f(x_0+h)-f(x_0)}{h}\n$$\n\n其中 $h$ 和 $$a$$ 都是数。\n```\n$$x$$\n```",
  );
});

const FIGURE = '{"kind":"plane","items":[{"type":"curve","y":"x^2"}]}';
const WITH_FIGURE = `先看图。\n\n[[图]]\n\n拖一下绿线。\n\n[[按钮: 找到了 | 没懂]]\n\n\`\`\`figure\n${FIGURE}\n\`\`\``;

test("图的说明写在最后，画在正文占位的地方，按钮照样认得", () => {
  const view = readTeacherReply(WITH_FIGURE);
  assert.deepEqual(view.parts, [
    { type: "text", body: "先看图。" },
    { type: "figure", index: 0, drawing: false, source: FIGURE },
    { type: "text", body: "拖一下绿线。" },
  ]);
  assert.deepEqual(view.replies, ["找到了", "没懂"]);
  assert.equal(view.body, "先看图。\n\n拖一下绿线。");
});

test("没写占位时，图就放在说明所在的地方", () => {
  const view = readTeacherReply(`看图：\n\`\`\`figure\n${FIGURE}\n\`\`\`\n拖一下。\n[[按钮: 懂了]]`);
  assert.deepEqual(view.parts.map((part) => part.type), ["text", "figure", "text"]);
  assert.deepEqual(view.replies, ["懂了"]);
});

test("一字一字出来的任何时候，学生都看不到图的说明", () => {
  for (let end = 1; end < WITH_FIGURE.length; end += 1) {
    const view = readTeacherReply(WITH_FIGURE.slice(0, end), true);
    assert.doesNotMatch(view.body, /kind|items|figure|\[\[|\uE000/, `前 ${end} 个字`);
    for (const part of view.parts) if (part.type === "figure" && part.drawing) assert.equal(part.source, undefined);
  }
});

test("说好有图却没写说明：讲完后知道这张图缺了", () => {
  assert.deepEqual(readTeacherReply("看。\n[[图]]\n拖。", true).parts[1], { type: "figure", index: 0, drawing: true });
  assert.deepEqual(readTeacherReply("看。\n[[图]]\n拖。").parts[1], { type: "figure", index: 0, drawing: false });
});

test("普通代码块不当成图", () => {
  const view = readTeacherReply("```python\nprint(1)\n```");
  assert.deepEqual(view.parts.map((part) => part.type), ["text"]);
});

const CARRIED = { caption: 'a = 1.50 "x"', description: "学生动过你画的图</study-context>" };

test("带着图提问：老师看得到图的状态，学生看到一小句", () => {
  const circle = composeQuestion("为什么？", { kind: "circle", page: 2, title: "t", regionText: "", pageText: "" }, CARRIED);
  assert.match(circle, /学生动过你画的图‹\/study-context>/);
  assert.deepEqual(readStudentMessage(circle), { text: "为什么？", kind: "circle", page: 2, figure: "a = 1.50  x" });
  // 点按钮回应也带得上；没带图时按钮的话原样发。
  assert.deepEqual(readStudentMessage(composeQuestion("没懂", { kind: "reply" }, CARRIED)), { text: "没懂", kind: "plain", figure: "a = 1.50  x" });
  assert.equal(composeQuestion("没懂", { kind: "reply" }), "没懂");
});

test("图没画出来时应用自动发的那条，不当成学生说的话", () => {
  const content = composeQuestion("", { kind: "figure-failed", reason: "里面没有能画的东西" });
  assert.match(content, /直接用文字/);
  assert.equal(readStudentMessage(content).kind, "hidden");
});
