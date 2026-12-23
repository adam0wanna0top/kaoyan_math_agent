import assert from "node:assert/strict";
import { register } from "node:module";
import test from "node:test";
import { SYLLABUS_FIGURES } from "./fixtures/study-figures.mjs";
import { WALKTHROUGH_FIGURES } from "./fixtures/study-walkthrough-figures.mjs";

register(new URL("./helpers/ts-import-hooks.mjs", import.meta.url));

const { parseFigure } = await import("../src/features/study/figure/spec.ts");
const { renderFigure } = await import("../src/features/study/figure/render.ts");
const { describeFigure, readoutLines } = await import("../src/features/study/figure/readouts.ts");
const { grabAt, dragTo, stiffDrags, easierAngle } = await import("../src/features/study/figure/drag.ts");
const { planeFrame } = await import("../src/features/study/figure/plane.ts");
const { cameraOf, fitOf, projectPoint } = await import("../src/features/study/figure/space.ts");
const { figureRoles } = await import("../src/features/study/figure/roles.ts");
const { TUTOR_MODE_SOURCE } = await import("../src/features/study/tutor.ts");
const { textWidth } = await import("../src/features/study/figure/format.ts");
const { readTeacherReply } = await import("../src/features/study/tutor-messages.ts");
const { MODE_LIMITS } = await import("@pi-desktop/shared");

const SIZE = { w: 460, h: 236 };
const open = (source) => {
  const parsed = parseFigure(typeof source === "string" ? source : JSON.stringify(source));
  assert.ok(parsed.ok, parsed.reason);
  return parsed.model;
};
const at = (model, params) => ({ ...model.home, params: { ...model.home.params, ...params } });
const reads = (model, params = {}) => readoutLines(model, at(model, params)).map((line) => line.text);

test("9 道验收题的样例图：每样东西都读得懂、画得出", () => {
  assert.equal(Object.keys(SYLLABUS_FIGURES).length, 9);
  for (const [name, source] of Object.entries(SYLLABUS_FIGURES)) {
    const model = open(source);
    assert.deepEqual(model.skipped, [], name);
    const scene = renderFigure(model, model.home, SIZE);
    assert.ok(scene.drawn > 0, name);
    for (const spot of model.spots) {
      const state = { params: { ...model.home.params, ...spot.params }, az: spot.az ?? model.home.az, el: spot.el ?? model.home.el };
      assert.ok(renderFigure(model, state, SIZE).drawn > 0, `${name}：${spot.label}`);
    }
  }
});

test("读数和题目答案对得上", () => {
  assert.equal(reads(open(SYLLABUS_FIGURES.tangent), { a: Math.E })[1], "切线过原点");
  assert.match(reads(open(SYLLABUS_FIGURES.asymptote), { a: 3 })[0], /6\.75\).*斜率 0/);
  assert.match(reads(open(SYLLABUS_FIGURES.area), { c: 2 })[0], /4\.5/);
  assert.match(reads(open(SYLLABUS_FIGURES.revolve), { a: 2 * Math.PI })[0], /360°.*25\.13/);
  assert.match(reads(open(SYLLABUS_FIGURES.saddle), { p: 1, q: 1 })[0], /−1$/);
  assert.match(reads(open(SYLLABUS_FIGURES.mean), { t: (2 * Math.sqrt(3)) / 3 })[1], /平行了/);
  assert.equal(reads(open(SYLLABUS_FIGURES.plane), { a: 1, b: 1 })[1], "切平面 2x + 2y − z = 2");
  assert.match(reads(open(SYLLABUS_FIGURES.volume), { h: 1 })[1], /2\.62/);
});

test("一样东西读不懂就跳过，其余照画；全读不懂才算画不出来", () => {
  const model = open({ kind: "plane", items: [{ type: "curve", y: "x^2" }, { type: "curve", y: "什么(x" }, { type: "怪东西" }] });
  assert.equal(model.items.length, 1);
  assert.equal(model.skipped.length, 2);
  assert.equal(parseFigure('{"kind":"plane","items":[{"type":"怪东西"}]}').ok, false);
  assert.equal(parseFigure("这不是图").ok, false);
});

test("切线、切平面只说是谁在哪里，切点、斜率、法向量由应用算", () => {
  const params = [{ name: "a", value: "e", min: 0.3, max: 5 }];
  const plane = open({ kind: "plane", params, defs: ["f(x)=ln(x)"], items: [{ type: "tangent", of: "f(x)", at: "a", drag: "a" }, { type: "tangent", of: "f", at: "a" }, { type: "tangent", of: "y=ln x", at: "a" }] });
  assert.deepEqual(plane.skipped, []);
  const env = plane.env({ a: Math.E });
  for (const line of plane.items) {
    const [x, y] = line.at(env);
    const [dx, dy] = line.dir(env);
    // y = ln x 在 (e, 1) 处的切线过原点。
    assert.ok(Math.abs(y - (x * dy) / dx) < 1e-6);
  }
  const [touch] = open({ kind: "space", items: [{ type: "plane", of: "x^2+y^2", at: [1, 1], size: 2 }] }).items;
  assert.deepEqual(touch.at({}).map((v) => Number(v.toFixed(6))), [1, 1, 2]);
  assert.deepEqual(touch.normal({}).map((v) => Number(v.toFixed(4))), [2, 2, -1]);
});

test("特殊值可以写成方程让应用解，显示成数", () => {
  const model = open({ kind: "plane", params: [{ name: "a", value: 1.6, min: 0.2, max: 5 }], defs: ["f(x)=ln(x)"], items: [{ type: "curve", y: "f(x)" }], spots: [{ label: "过原点", set: { a: "root(f(x)-x*f'(x),x,1,4)" } }] });
  assert.ok(Math.abs(model.spots[0].params.a - Math.E) < 1e-6);
  assert.deepEqual(model.params[0].snaps.map((s) => s.label), ["1.6", "2.718"]);
});

test("躲着断点切成两段的同一条曲线合回一整条，涂不同颜色的不合", () => {
  const curve = (x, extra = {}) => ({ type: "curve", y: "x^3/(x-1)^2", x, ...extra });
  const [joined, ...rest] = open({ kind: "plane", items: [curve([-2.5, 0.55]), curve([1.45, 4.6], { label: "C" })] }).items;
  assert.equal(rest.length, 0);
  assert.equal(joined.range, undefined);
  assert.equal(joined.label, "C");
  assert.equal(open({ kind: "plane", items: [curve([-1, 0], { color: "blue" }), curve([0, 0.5], { color: "pink" })] }).items.length, 2);
});

test("平面图：按住点拖，点沿曲线走，靠近特殊值会吸住", () => {
  const model = open(SYLLABUS_FIGURES.tangent);
  const { X, Y } = planeFrame(model, SIZE.w, SIZE.h);
  const grab = grabAt(model, model.home, SIZE, X(1.5) + 5, Y(Math.log(1.5)));
  assert.equal(grab?.what, "item");
  const { state } = dragTo(model, model.home, SIZE, grab, X(Math.E) + 5, Y(1));
  assert.equal(state.params.a, Math.E);
  const far = dragTo(model, model.home, SIZE, grab, 5000, 0).state;
  assert.ok(far.params.a <= 5);
  // 空白处不抢手势，让对话能滑。
  assert.equal(grabAt(model, model.home, SIZE, X(-1.2), Y(2.3)), null);
});

test("平面图：按住直线也能拖", () => {
  const model = open(SYLLABUS_FIGURES.area);
  const { X, Y } = planeFrame(model, SIZE.w, SIZE.h);
  const grab = grabAt(model, model.home, SIZE, X(0.5), Y(2.5));
  assert.deepEqual(grab?.drag, ["c"]);
  const { state } = dragTo(model, model.home, SIZE, grab, X(0.5), Y(3.5));
  assert.ok(Math.abs(state.params.c - 3) < 0.05, String(state.params.c));
});

test("立体图：空白处是转图，按住点是拖点，点一直跟着手指", () => {
  const model = open(SYLLABUS_FIGURES.plane);
  const turn = grabAt(model, model.home, SIZE, 4, 4);
  assert.equal(turn?.what, "turn");
  const turned = dragTo(model, model.home, SIZE, turn, 104, 4).state;
  assert.notEqual(turned.az, model.home.az);
  assert.deepEqual(turned.params, model.home.params);

  const camera = cameraOf(model, model.home, SIZE.w, SIZE.h);
  const [px, py] = projectPoint(model, camera, [1, 1, 2]);
  const [tx, ty] = projectPoint(model, camera, [0.6, 0.8, 1]);
  const grab = grabAt(model, model.home, SIZE, px, py);
  assert.equal(grab?.what, "item");
  const { a, b } = dragTo(model, model.home, SIZE, grab, tx, ty).state.params;
  assert.ok(Math.abs(a - 0.6) < 0.03 && Math.abs(b - 0.8) < 0.03, `${a}, ${b}`);
});

test("立体图：正对着戳向眼睛的方向不好拖，能找到好拖的角度", () => {
  const model = open({ kind: "space", params: [{ name: "t", value: 0.5, min: 0, max: 1 }], items: [{ type: "sphere", r: 1 }, { type: "point", at: [0, 0, "t"], drag: "t" }] });
  const above = { ...model.home, el: 88 };
  const [stiff] = stiffDrags(model, above, SIZE).values();
  assert.ok(stiff);
  const angle = easierAngle(model, above, SIZE, stiff.index, stiff.drag);
  assert.ok(angle);
  assert.equal(stiffDrags(model, { ...above, ...angle }, SIZE).size, 0);
});

test("带给老师的话写清图现在的样子", () => {
  const plane = open(SYLLABUS_FIGURES.tangent);
  const told = describeFigure(plane, at(plane, { a: 2 }));
  assert.equal(told.caption, "切点 x = 2");
  assert.match(told.description, /学生动过你画的图《y=ln x 的切线》/);
  assert.match(told.description, /你画的时候是 1\.5/);
  const space = open(SYLLABUS_FIGURES.volume);
  assert.equal(describeFigure(space, { ...space.home, az: 80 }).caption, "现在这个角度");
});

test("只有最新一张是大图；说图不对重画的，旧图收起；圈了新地方就不接着画", () => {
  const teacher = (key, extra = {}) => ({ type: "teacher", figures: [{ key, source: JSON.stringify({ kind: "plane", title: key, items: [{ type: "curve", y: "x" }], ...extra }), drawing: false }] });
  const said = (text, kind = "none") => ({ type: "student", kind, text });
  const roles = (items) => {
    const { current, roles: map } = figureRoles(items);
    return { current, ...Object.fromEntries([...map].map(([key, { role, previous }]) => [key, previous ? `${role}<${previous}` : role])) };
  };
  assert.deepEqual(roles([teacher("a"), said("懂了，继续", "plain"), teacher("b")]), { current: "b", a: "past", b: "current<a" });
  assert.deepEqual(roles([teacher("a"), said("图不对"), teacher("b")]), { current: "b", a: "wrong", b: "current" });
  assert.deepEqual(roles([teacher("a"), said("好"), teacher("b", { redraw: true })]), { current: "b", a: "wrong", b: "current" });
  assert.deepEqual(roles([teacher("a"), said("这里呢", "circle"), teacher("b")]), { current: "b", a: "past", b: "current" });
  assert.deepEqual(roles([teacher("a"), said("这里呢", "circle")]), { current: null, a: "past" });
});

test("算不过来的图当作画不出来，不会把应用算死；一两层积分照常画", () => {
  const curve = (y, defs = []) => JSON.stringify({ kind: "plane", defs, items: [{ type: "curve", y }] });
  const started = performance.now();
  const heavy = parseFigure(curve("d(x)", ["a(x)=int(sin(t),t,0,x)", "b(x)=int(a(t),t,0,x)", "c(x)=int(b(t),t,0,x)", "d(x)=int(c(t),t,0,x)"]));
  assert.equal(heavy.ok, false);
  assert.match(heavy.reason, /算不过来/);
  assert.ok(performance.now() - started < 5000);
  assert.ok(parseFigure(curve("int(sin(t)/t,t,0,x)")).ok);
  assert.ok(parseFigure(curve("int(int(t*s,s,0,t),t,0,x)")).ok);
});

test("立体图里几样东西的名字不叠在一起", () => {
  const model = open({ kind: "space", params: [{ name: "r", value: 0.6, min: 0.1, max: 1.4 }], view: { az: -60, el: 28, z: [-0.2, 2.6] }, items: [
    { type: "surface", z: "sqrt(x^2+y^2)", r: [0, 1], label: "z=√(x²+y²)" },
    { type: "surface", z: "2-x^2-y^2", r: [0, 1], label: "z=2-x²-y²" },
    { type: "circle", center: [0, 0, 1], r: 1, color: "black", label: "交线 r=1" },
    { type: "region", r: [0, "r"], z: 0, label: "底面投影" },
  ] });
  const names = renderFigure(model, model.home, SIZE).prims.filter((prim) => prim.t === "label" && prim.text.length > 1);
  assert.equal(names.length, 4);
  for (const [i, a] of names.entries()) {
    for (const b of names.slice(i + 1)) {
      const apart = Math.abs(a.y - b.y) >= (a.size + b.size) / 2 || Math.abs(a.x - b.x) >= (textWidth(a.text, a.size) + textWidth(b.text, b.size)) / 2;
      assert.ok(apart, `${a.text} 和 ${b.text}`);
    }
  }
});

test("切平面正好侧对着人时，自动转开一点；看得清时照老师的角度", () => {
  const home = (az) => open({ kind: "space", view: { az, el: 35 }, items: [{ type: "surface", z: "x^2+y^2", x: [-1.5, 1.5], y: [-1.5, 1.5] }, { type: "plane", of: "x^2+y^2", at: [1, 1], size: 1.2 }] }).home;
  assert.notEqual(home(-50).az, -50);
  assert.ok(Math.abs(home(-50).az + 50) <= 60);
  assert.equal(home(40).az, 40);
});

test("立体图里加一条直线，立体不会被挤小", () => {
  const solid = { type: "revolve", x: [0, 4], upper: "sqrt(x)", lower: 0, axis: "x" };
  const size = (items) => fitOf(open({ kind: "space", items })).halfW;
  const alone = size([solid]);
  const withLine = size([solid, { type: "line", through: [[4, 0, 0], [4, 2, 0]] }]);
  assert.ok(withLine < alone * 1.35, `${withLine} 对 ${alone}`);
});

test("老师提示词：没超过长度上限，里面的例子自己画得出来", () => {
  const body = TUTOR_MODE_SOURCE.replace(/^---[\s\S]*?\n---\n/, "");
  assert.ok(Buffer.byteLength(body) <= MODE_LIMITS.promptBytes, `${Buffer.byteLength(body)} 字节`);
  assert.doesNotMatch(body, /\{\{/);
  const example = /(我们先看割线[\s\S]*?\n```figure\n[\s\S]*?\n```)/.exec(body)?.[1];
  const reply = readTeacherReply(example);
  assert.deepEqual(reply.parts.map((part) => part.type), ["text", "figure", "text"]);
  assert.deepEqual(open(reply.parts[1].source).skipped, []);
});

test("老师提示词里每种写法都读得懂", () => {
  const [plane, space] = ["平面图的 items：", "立体图的 items"].map((title) => {
    const from = TUTOR_MODE_SOURCE.indexOf(title);
    return TUTOR_MODE_SOURCE.slice(from, TUTOR_MODE_SOURCE.indexOf("\n\n", from));
  });
  const check = (kind, text, extra) => {
    const items = [...text.matchAll(/\{"type".*?\}(?=[　，；\s]|$)/g)].map((m) => m[0]).filter((item) => !item.includes("…"));
    assert.ok(items.length >= 7, `${kind} 只找到 ${items.length} 个`);
    for (const item of items) {
      const model = open({ kind, params: [{ name: "a", value: 1, min: 0, max: 3 }, { name: "b", value: 1, min: 0, max: 3 }, { name: "c", value: 1, min: 0, max: 3 }], defs: ["f(x)=x^2", "h=1", "R=h/2"], ...extra, items: [JSON.parse(item)] });
      assert.deepEqual(model.skipped, [], item);
    }
  };
  check("plane", plane, {});
  check("space", space, { points: { A: [0, 0, 0], B: [1, 0, 0], C: [0, 1, 0], D: [0, 0, 1] } });
  assert.deepEqual(open({ kind: "space", points: { A: [0, 0, 0], B: [1, 0, 0], C: [0, 1, 0], D: [0, 0, 1] }, items: [{ type: "polyhedron", faces: ["ABC", "ABD", "ACD", "BCD"] }] }).skipped, []);
});

test("切平面写死了，拖切点时也跟着走，方程由应用现算", () => {
  const model = open(WALKTHROUGH_FIGURES.tangentPlane);
  const plane = model.items.find((item) => item.type === "patch");
  for (const [a, b] of [[1, 1], [0.5, -0.4], [0, 0]]) {
    const env = model.env({ a, b });
    const near = (got, want) => got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) < 1e-5, `${got} ≠ ${want}`));
    near(plane.at(env), [a, b, a * a + b * b]);
    near(plane.normal(env), [2 * a, 2 * b, -1]);
  }
  assert.deepEqual(reads(model), ["切平面 2x + 2y − z = 2", "动点处法向量 (2, 2, −1)"]);
  assert.equal(reads(model, { a: 0.5, b: -0.5 })[0], "切平面 x − y − z = 0.50");
  assert.equal(reads(model, { a: 0, b: 0 })[0], "切平面 z = 0");
  // 题目问的那一点是参照，不跟着走。
  assert.deepEqual(model.items.find((item) => item.label === "(1,1,2)").at(model.env({ a: 0, b: 0 })), [1, 1, 2]);
});

test("用法向量写死的切平面、法向量箭头、垂线，也跟着能拖的点走", () => {
  const model = open({
    kind: "space", params: [{ name: "a", value: 1, min: -2, max: 2 }, { name: "b", value: 1, min: -2, max: 2 }],
    items: [
      { type: "surface", z: "x^2+y^2", r: [0, 1.6] },
      { type: "point", at: ["a", "b", "a^2+b^2"], drag: ["a", "b"] },
      { type: "plane", at: [1, 1, 2], normal: [2, 2, -1] },
      { type: "arrow", from: [1, 1, 2], to: [3, 3, 1], label: "n" },
      { type: "segment", from: [1, 1, 2], to: [1, 1, 0] },
      { type: "plane", at: [0, 0, 1], normal: [0, 0, 1], label: "z=1" },
    ],
  });
  const env = model.env({ a: 0, b: 1 });
  const round = (v) => v.map((n) => Number(n.toFixed(4)) + 0);
  const [, , plane, arrow, drop, flat] = model.items;
  assert.deepEqual([round(plane.at(env)), round(plane.normal(env))], [[0, 1, 1], [0, 2, -1]]);
  assert.deepEqual(round(arrow.at(env, 0)), [0, 1, 1]);
  const [x, y, z] = arrow.at(env, 1);
  assert.ok(Math.abs(x) < 1e-5 && Math.abs((y - 1) / (z - 1) + 2) < 1e-5);
  assert.deepEqual(round(drop.at(env, 1)), [0, 1, 0]);
  assert.deepEqual(round(flat.at(env)), [0, 0, 1]);
});

test("平面图里写死的切线跟着切点走；本来就该不动的线不动", () => {
  const params = [{ name: "a", value: 1, min: -3, max: 3 }];
  const point = { type: "point", at: ["a", "a^2"], drag: "a" };
  const curve = { type: "curve", y: "x^2" };
  const stuck = open({ kind: "plane", params, items: [curve, point, { type: "tangent", of: "x^2", at: 1, label: "y=2x-1" }], readouts: ["切线 y = 2x - 1"] });
  const env = stuck.env({ a: 2 });
  assert.deepEqual(stuck.items[2].at(env).map((v) => Number(v.toFixed(5))), [2, 4]);
  assert.equal(Number((stuck.items[2].dir(env)[1] / stuck.items[2].dir(env)[0]).toFixed(5)), 4);
  assert.deepEqual(reads(stuck, { a: 2 }), ["切线 y = 4x − 4"]);
  // 割线、别处的切线都不是“拖着的这个点的切线”。
  const still = open({ kind: "plane", params, items: [curve, point, { type: "tangent", of: "x^2", at: -1 }, { type: "line", through: [[1, 1], [0, 0]] }], readouts: ["切线 y = -2x - 1"] });
  for (const line of still.items.slice(2)) assert.deepEqual(line.at(still.env({ a: 2 })), line.at(still.env({ a: 1 })));
  assert.equal(reads(still, { a: 2 }).length, 1);
});

test("“看 A”按下去真的到 A；到不了就不给这个按钮", () => {
  const stray = open(WALKTHROUGH_FIGURES.extremum);
  assert.deepEqual(stray.spots, []);
  assert.match(stray.skipped.join(), /看 A/);
  const source = JSON.parse(WALKTHROUGH_FIGURES.extremum);
  source.params = [{ name: "a", value: 0.5, min: -1.5, max: 1.5 }, { name: "b", value: 0.5, min: -1.5, max: 1.5 }];
  source.items[4] = { type: "point", of: "f(x,y)", at: ["a", "b"], drag: ["a", "b"], label: "观察点" };
  source.spots = [{ label: "看 A", set: { a: 0, b: 0 } }, { label: "看 O", set: { a: 0, b: 0 } }];
  source.readouts = [];
  const model = open(source);
  assert.deepEqual(model.spots.map((spot) => spot.params), [{ a: 1, b: 1 }, { a: 0, b: 0 }]);
  assert.ok(Math.abs(model.items[4].at(model.env({ a: 1, b: 1 }))[2] + 1) < 1e-9);
});

test("视角写进 set 里的按钮也认", () => {
  const spots = [{ label: "从正上方看", set: { view: { az: -90, el: 80 } } }, { label: "从侧面看", view: { az: 0, el: 5 } }];
  const model = open({ kind: "space", items: [{ type: "surface", z: "x^2+y^2", r: [0, 1] }], spots });
  assert.deepEqual(model.spots, [{ label: "从正上方看", params: {}, az: -90, el: 80 }, { label: "从侧面看", params: {}, az: 0, el: 5 }]);
});

test("只写了切平面，也有一个能拖的切点", () => {
  const model = open({ kind: "space", params: [{ name: "a", value: 1, min: -1, max: 1 }, { name: "b", value: 1, min: -1, max: 1 }], items: [{ type: "surface", z: "x*y", x: [-1, 1], y: [-1, 1] }, { type: "plane", of: "x*y", at: ["a", "b"] }] });
  assert.deepEqual(model.items.filter((item) => item.type === "point").map((item) => item.drag), [["a", "b"]]);
  assert.deepEqual(reads(model), ["切平面 x + y − z = 1"]);
});

test("立体小图里，面和线的名字不压在图形上，也不互相压", () => {
  const model = open(WALKTHROUGH_FIGURES.solid);
  const scene = renderFigure(model, model.home, SIZE);
  const names = scene.prims.filter((prim) => prim.t === "label" && prim.text.length > 1);
  const raster = scene.prims.find((prim) => prim.t === "raster");
  const covered = (x, y) => raster.data[(Math.floor(y) * raster.w + Math.floor(x)) * 4 + 3] > 0;
  assert.equal(names.length, 4);
  for (const name of names) {
    const half = textWidth(name.text, name.size) / 2;
    if (name.text !== "底面投影") assert.ok(!covered(name.x, name.y), name.text);
    for (const other of names) if (other !== name) assert.ok(Math.abs(other.y - name.y) >= name.size * 0.9 || Math.abs(other.x - name.x) >= half + textWidth(other.text, other.size) / 2, `${name.text} 压着 ${other.text}`);
  }
});
