import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import test from "node:test";

register(new URL("./helpers/ts-import-hooks.mjs", import.meta.url));

const { blocksTouchScroll, drawsCircle } = await import("../src/features/study/pointer-route.ts");

const plain = { fingerCircling: false, touchAsPen: false };

test("Apple Pencil 和鼠标直接圈，不管开关在哪", () => {
  for (const options of [plain, { fingerCircling: true, touchAsPen: false }, { fingerCircling: false, touchAsPen: true }]) {
    assert.equal(drawsCircle("pen", options), true);
    assert.equal(drawsCircle("mouse", options), true);
  }
});

test("开关在“手指”：手指拖动是滑讲义，点了“圈”才画", () => {
  assert.equal(drawsCircle("touch", plain), false);
  assert.equal(blocksTouchScroll(plain), false);
  const circling = { fingerCircling: true, touchAsPen: false };
  assert.equal(drawsCircle("touch", circling), true);
  assert.equal(blocksTouchScroll(circling), true);
});

test("开关在“笔”：手指当笔直接圈，不用先点“圈”，也不滚讲义", () => {
  const pen = { fingerCircling: false, touchAsPen: true };
  assert.equal(drawsCircle("touch", pen), true);
  assert.equal(blocksTouchScroll(pen), true);
});

test("不认识的输入不画圈", () => {
  assert.equal(drawsCircle("", { fingerCircling: true, touchAsPen: true }), false);
});

test("调试开关在讲义页里只出现在调试构建的条件后面", () => {
  // 正式构建里 import.meta.env.MODE 被替换成 "production"，这些分支连同 DebugInputToggle 一起被删掉。
  const source = readFileSync(new URL("../src/features/study/PdfPane.tsx", import.meta.url), "utf8");
  const uses = [...source.matchAll(/<DebugInputToggle\b|shellAllowsDebugTools\(\)/g)];
  assert.ok(uses.length >= 2);
  for (const use of uses) {
    const before = source.slice(Math.max(0, use.index - 80), use.index);
    assert.match(before, /import\.meta\.env\.MODE === "debug" &&[^;]*$/, `没有被调试构建条件挡住：${use[0]}`);
  }
});
