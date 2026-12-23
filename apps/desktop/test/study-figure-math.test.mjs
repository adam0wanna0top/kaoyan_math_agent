import assert from "node:assert/strict";
import { register } from "node:module";
import test from "node:test";

register(new URL("./helpers/ts-import-hooks.mjs", import.meta.url));

const { compileExpr } = await import("../src/features/study/figure/expr.ts");
const { parseLooseJson } = await import("../src/features/study/figure/loose-json.ts");
const { plainMath, textRuns, tidy } = await import("../src/features/study/figure/format.ts");

const scope = (...vars) => ({ vars: new Set(vars), fns: new Map() });
const value = (text, env = {}) => compileExpr(text, scope(...Object.keys(env)))(env);
const near = (actual, expected, tolerance = 1e-6) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} ≠ ${expected}`);

test("算式：四则、乘方、省略乘号和常用函数", () => {
  near(value("2x^2-3x+1", { x: 2 }), 3);
  near(value("-x^2", { x: 3 }), -9);
  near(value("2^3^2"), 512);
  near(value("x(x+1)", { x: 4 }), 20);
  near(value("2pi"), 2 * Math.PI);
  near(value("ln(e)+sin(pi/2)+sqrt(16)+abs(-2)"), 8);
  near(value("if(h<=1, h, sqrt(2-h))", { h: 1.75 }), 0.5);
});

test("算式：LaTeX 写法也认", () => {
  near(value("\\frac{1}{2}x^{2}", { x: 4 }), 8);
  near(value("\\sqrt{x}\\cdot 3", { x: 9 }), 9);
});

test("导数和积分算得准", () => {
  const fns = new Map([["f", { params: ["x"], body: compileExpr("x^3/(x-1)^2", scope("x")) }]]);
  const at = (text, x) => compileExpr(text, { vars: new Set(["x"]), fns })({ x });
  near(at("f'(x)", 3), 0, 1e-5);
  near(at("f''(x)", 0), 0, 1e-3);
  near(value("int(x+2-x^2, x, -1, 2)"), 4.5, 1e-6);
});

test("只算算式：别的东西一律不认", () => {
  for (const bad of ["alert(1)", "x.constructor", "window", "a=>a", "x;y", "`x`", "x[0]", ""]) {
    assert.throws(() => compileExpr(bad, scope("x")), undefined, bad);
  }
});

test("说明写得不太规矩也读得出来", () => {
  // 读出来的对象不带原型，比较前摊平。
  const plain = (text) => JSON.parse(JSON.stringify(parseLooseJson(text)));
  assert.deepEqual(plain('{"a": [1, 2,], // 备注\n "b": "x", }'), { a: [1, 2], b: "x" });
  assert.deepEqual(plain("{kind: 'plane', at: [0, sqrt(2)]}"), { kind: "plane", at: [0, "sqrt(2)"] });
  assert.equal(parseLooseJson('{"label": "$\\frac{1}{2}$"}').label.includes("frac"), true);
  assert.throws(() => parseLooseJson("画不出来"));
});

test("图上的字：公式变成普通字符，负号和尾零理好", () => {
  assert.equal(plainMath("$y=\\sqrt{x}$").includes("\\"), false);
  assert.equal(tidy(-1e-9, 2), "0");
  assert.match(tidy(-1.5, 2), /^−1\.50?$/);
});

test("标签里的下标：偏导的几个字母一起缩小，后面的字不受影响", () => {
  const subs = (text) => textRuns(text).filter((run) => run.shift === "sub").map((run) => run.text);
  assert.deepEqual(subs("z_xx=6>0"), ["xx"]);
  assert.deepEqual(subs("f_xy 和 f_x"), ["xy", "x"]);
  assert.deepEqual(subs("x_0 到 x_{12}"), ["0", "12"]);
  assert.deepEqual(textRuns("y=x^2").at(-1), { text: "2", shift: "sup" });
});
