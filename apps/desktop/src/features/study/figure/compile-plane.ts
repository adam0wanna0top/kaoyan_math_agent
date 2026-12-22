/** 平面图里每一样东西怎么读。 */
import { asList, asText, type Compiler, type Dict } from "./compiler";
import { derivative, ExprError, type Fn } from "./expr";
import { plainMath } from "./format";
import type { Loose } from "./loose-json";
import type { PlaneItem, Range, VecFn } from "./types";

const TAU: Range = [() => 0, () => Math.PI * 2];

/** 找参数曲线的变量：`t: [0, 1]`、`theta: [...]`，或者 `var` + `range`。 */
export function curveVariable(c: Compiler, item: Dict): { name: string; range: Range } {
  const named = asText(item.var) ?? asText(item.variable);
  const key = ["t", "s", "u", "theta", "θ", "phi", "φ"].find((name) => Array.isArray(item[name]));
  const name = named ?? key ?? "t";
  const range = (key && !named ? item[key] : undefined) ?? item.range ?? item.domain ?? (named ? item[named] : undefined);
  return { name: name === "θ" ? "theta" : name === "φ" ? "phi" : name, range: range === undefined ? TAU : c.range(range) };
}

/** 两个端点：`from`/`to` 或 `points: [P, Q]`。 */
export function endpoints(c: Compiler, item: Dict): [VecFn, VecFn] {
  const points = asList(item.points);
  const from = item.from ?? item.start ?? points[0];
  const to = item.to ?? item.end ?? points[1];
  if (from === undefined || to === undefined) throw new ExprError("要写上从哪到哪");
  return [c.point(from), c.point(to)];
}

/** 曲线 `of` 在 x = `at` 处的切线：切点和斜率由应用算，老师不用自己代。 */
function tangentTo(c: Compiler, item: Dict): { at: VecFn; dir: VecFn } {
  const f = c.graph(item.of, ["x"]);
  const where = item.at ?? item.x ?? item.through;
  const x = c.expr(Array.isArray(where) ? where[0] : where);
  return {
    at: (env) => [x(env), f({ ...env, x: x(env) })],
    dir: (env) => {
      const slope = derivative((v) => f({ ...env, x: v }), x(env));
      return Number.isFinite(slope) ? [1, slope] : [0, 1];
    },
  };
}

export function lineThrough(c: Compiler, item: Dict): { at: VecFn; dir: VecFn } {
  const points = asList(item.points);
  const through = item.through ?? item.at ?? item.point ?? points[0];
  if (item.slope !== undefined) {
    const slope = c.expr(item.slope);
    return { at: c.point(through ?? [0, 0]), dir: (env) => (Number.isFinite(slope(env)) ? [1, slope(env)] : [0, 1]) };
  }
  // `through: [P, Q]` 也是两点。
  const pair = Array.isArray(through) && (Array.isArray(through[0]) || (through.length === 2 && through.every((p) => typeof p === "string" && c.points.has(p)))) ? through : points;
  if (item.direction !== undefined || item.dir !== undefined) return { at: c.point(through), dir: c.point(item.direction ?? item.dir) };
  const [a, b] = pair.length > 1 ? [c.point(pair[0]), c.point(pair[1])] : endpoints(c, item);
  return {
    at: a,
    dir: (env) => {
      const p = a(env);
      return b(env).map((v, i) => v - p[i]);
    },
  };
}

function compileCurve(c: Compiler, item: Dict): PlaneItem {
  const look = c.look(item, "black");
  const drag = c.drag(item.drag);
  const y = item.y ?? item.expr ?? item.f ?? item.formula;
  if (c.has(item.r)) {
    const { name, range } = curveVariable(c, item.theta || item.var ? item : { ...item, theta: item.range ?? ["0", "2*pi"] });
    const r = c.expr(item.r, [name]);
    return { ...look, type: "param", variable: name, range, drag, x: (env) => r(env) * Math.cos(env[name]), y: (env) => r(env) * Math.sin(env[name]) };
  }
  const xIsExpr = typeof item.x === "string" && !/^\s*\[/.test(item.x);
  if (xIsExpr && c.has(y)) {
    const { name, range } = curveVariable(c, item);
    return { ...look, type: "param", variable: name, range, drag, x: c.expr(item.x, [name]), y: c.expr(y, [name]) };
  }
  if (xIsExpr) {
    const along = Array.isArray(item.y) ? item.y : (item.domain ?? item.range);
    return { ...look, type: "graph", of: "y", f: c.expr(item.x, ["y"]), drag, ...(along ? { range: c.range(along) } : {}) };
  }
  const along = Array.isArray(item.x) ? item.x : (item.domain ?? item.range);
  return { ...look, type: "graph", of: "x", f: c.expr(y, ["x"]), drag, ...(along ? { range: c.range(along) } : {}) };
}

function compileRegion(c: Compiler, item: Dict): PlaneItem {
  const look = c.look(item, "blue");
  const zero: Fn = () => 0;
  const bound = (keys: string[], variable: string): Fn => {
    const key = keys.find((name) => c.has(item[name]));
    return key ? c.expr(item[key], [variable]) : zero;
  };
  if (item.points !== undefined) return { ...look, type: "polygon", edges: false, points: asList(item.points).map((p) => c.point(p)) };
  if (item.theta !== undefined || item.r !== undefined) {
    const r = Array.isArray(item.r) ? item.r : ["0", item.r as Loose];
    return { ...look, type: "polar", theta: item.theta === undefined ? TAU : c.range(item.theta), low: c.expr(r[0], ["theta"]), high: c.expr(r[1], ["theta"]) };
  }
  // 上下或左右边界也可以直接写成 y: [下, 上]。
  if (Array.isArray(item.x) && Array.isArray(item.y)) {
    const inner = item.y.some((v) => /x/.test(asText(v) ?? ""));
    if (inner || !item.x.some((v) => /y/.test(asText(v) ?? ""))) return { ...look, type: "between", along: "x", range: c.range(item.x), low: c.expr(item.y[0], ["x"]), high: c.expr(item.y[1], ["x"]) };
    return { ...look, type: "between", along: "y", range: c.range(item.y), low: c.expr(item.x[0], ["y"]), high: c.expr(item.x[1], ["y"]) };
  }
  if (Array.isArray(item.y)) return { ...look, type: "between", along: "y", range: c.range(item.y), low: bound(["left", "lower", "low"], "y"), high: bound(["right", "upper", "high"], "y") };
  return { ...look, type: "between", along: "x", range: c.range(item.x ?? item.range ?? item.domain), low: bound(["lower", "low", "bottom"], "x"), high: bound(["upper", "high", "top"], "x") };
}

export function compilePlaneItem(c: Compiler, item: Dict): PlaneItem {
  const type = (asText(item.type) ?? "").toLowerCase();
  const drag = c.drag(item.drag);
  switch (type) {
    case "curve":
    case "function":
    case "graph":
    case "plot":
      return compileCurve(c, item);
    case "line":
    case "asymptote":
    case "tangent": {
      const look = c.look(item, type === "asymptote" ? "gray" : "green", "gray");
      if (type === "asymptote") look.dash = true;
      if (c.has(item.of)) return { ...look, type: "line", ...tangentTo(c, item), drag };
      if (c.has(item.x) && !c.has(item.y)) {
        const x = c.expr(item.x);
        return { ...look, type: "line", at: (env) => [x(env), 0], dir: () => [0, 1], drag };
      }
      if (c.has(item.y) || c.has(item.expr)) return { ...compileCurve(c, { ...item, x: null }), ...look };
      return { ...look, type: "line", ...lineThrough(c, item), drag };
    }
    case "segment":
    case "arrow":
    case "vector": {
      const [from, to] = endpoints(c, item);
      return { ...c.look(item, "green", "gray"), type: "segment", from, to, arrow: type !== "segment", drag };
    }
    case "circle": {
      const center = c.point(item.center ?? item.at ?? [0, 0]);
      const r = c.expr(item.r ?? item.radius);
      return { ...c.look(item, "black"), type: "param", variable: "_angle", range: TAU, drag, closed: true, x: (env) => center(env)[0] + r(env) * Math.cos(env._angle), y: (env) => center(env)[1] + r(env) * Math.sin(env._angle) };
    }
    case "region":
    case "area":
      return compileRegion(c, item);
    case "polygon":
      return { ...c.look(item, "black"), type: "polygon", edges: true, points: asList(item.points).map((p) => c.point(p)) };
    case "point": {
      const at = c.point(item.at ?? item.point ?? [item.x ?? 0, item.y ?? 0]);
      return { ...c.look(item, drag ? "green" : "black"), type: "point", at, drag, hollow: item.hollow === true };
    }
    case "text":
    case "label":
      return { ...c.look(item, "black"), type: "text", at: c.point(item.at ?? [item.x ?? 0, item.y ?? 0]), text: plainMath(asText(item.text) ?? asText(item.label) ?? "") };
    default:
      throw new ExprError(`不认识“${type}”`);
  }
}
