import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { register } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { SYLLABUS_FIGURES } from "./fixtures/study-figures.mjs";

register(new URL("./helpers/ts-import-hooks.mjs", import.meta.url));
// 没有 requestAnimationFrame 时动画直接到终点；存盘的计时器用 node 自己的。
globalThis.window ??= globalThis;

const { parseFigure } = await import("../src/features/study/figure/spec.ts");
const { FigureStore } = await import("../src/features/study/figure/figure-store.ts");
const { createStudyFigureStore } = await import("../electron/main/study-figures.ts");

const model = parseFigure(SYLLABUS_FIGURES.tangent).model;
const solid = parseFigure(SYLLABUS_FIGURES.saddle).model;

test("学生动过：提问带上，位置存下来；重开还在原处", () => {
  const saves = [];
  const store = new FigureStore((key, state) => saves.push([key, state]));
  const figure = store.get("m1:0", model);
  assert.equal(store.carried, null);
  figure.touch();
  figure.set({ ...figure.state, params: { a: 2.2 } });
  assert.equal(store.carried, "m1:0");
  store.flush();
  assert.equal(saves.at(-1)[1].params.a, 2.2);

  const again = new FigureStore(() => {});
  again.load({ "m1:0": saves.at(-1)[1] });
  assert.equal(again.get("m1:0", model).state.params.a, 2.2);
  // 重开以后没再动，不自动带图。
  assert.equal(again.carried, null);
});

test("只有复位才回到老师画的样子，存的位置也清掉", () => {
  const saves = [];
  const store = new FigureStore((key, state) => saves.push([key, state]));
  store.load({ k: { params: { a: 4 }, az: 0, el: 0 } });
  const figure = store.get("k", model);
  assert.equal(figure.atHome, false);
  figure.reset();
  assert.equal(figure.atHome, true);
  assert.equal(store.carried, null);
  store.flush();
  assert.deepEqual(saves.at(-1), ["k", null]);
});

test("点特殊位置按钮也算动过；存下的值超出范围时拉回来", () => {
  const store = new FigureStore(() => {});
  store.load({ far: { params: { a: 99 }, az: 0, el: 0 } });
  assert.equal(store.get("far", model).state.params.a, 5);
  const figure = store.get("s", solid);
  figure.goSpot(solid.spots[1]);
  assert.equal(store.carried, "s");
  assert.equal(figure.state.params.p, 0);
  assert.ok(Math.abs(figure.state.az + 45) < 1e-9);
  store.flush();
});

test("图的位置存成文件：读回、清掉、坏数据不挡路", async () => {
  const dir = await mkdtemp(join(tmpdir(), "study-figures-"));
  const warnings = [];
  try {
    const store = createStudyFigureStore(dir, { warn: (message) => warnings.push(message) });
    const id = "0b8f3c1e-7d0a-4a55-9a34-2f5b1f6a7c10";
    const state = { params: { a: 2 }, az: 10, el: 20 };
    assert.deepEqual(await store.read(id), {});
    await Promise.all([store.save(id, "m1:0", state), store.save(id, "m2:0", state)]);
    assert.deepEqual(await createStudyFigureStore(dir).read(id), { "m1:0": state, "m2:0": state });
    await store.save(id, "m1:0", null);
    assert.deepEqual(Object.keys(await store.read(id)), ["m2:0"]);
    for (const bad of [{ params: {}, az: Number.NaN, el: 0 }, "x"]) {
      await assert.rejects(async () => store.save(id, "m3:0", bad));
    }
    // 单个参数不是数时只丢掉它。
    await store.save(id, "m2:0", { params: { a: 2, b: "x" }, az: 10, el: 20 });
    assert.deepEqual((await store.read(id))["m2:0"], state);
    await assert.rejects(async () => store.save("../../x", "m1:0", state));
    const file = join(dir, "study", "figures", `${id}.json`);
    assert.match(await readFile(file, "utf8"), /m2:0/);
    await writeFile(file, "坏了");
    assert.deepEqual(await createStudyFigureStore(dir, { warn: (m) => warnings.push(m) }).read(id), {});
    assert.ok(warnings.length > 0);
    await store.remove(id);
    assert.deepEqual(await createStudyFigureStore(dir).read(id), {});
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
