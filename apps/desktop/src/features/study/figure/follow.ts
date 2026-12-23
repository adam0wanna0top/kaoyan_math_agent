/**
 * 拖一个点，正在讲的东西要跟着它动。老师常把切线、切平面写死在点的初始位置上，学生一拖，
 * 点走了、面还留在原地。这里在编译完以后核对一遍：初始时正好贴着能拖的点、又和曲线（曲面）
 * 相切或垂直的，改成跟着那个点走，图下面的方程也由应用现算。
 *
 * 只认“位置和方向都对得上”的东西，两端连线这类本来就该不动的不会被带走。
 */
import { asText, type Compiler, type Dict } from "./compiler";
import { derivative, type Env, type Fn } from "./expr";
import { equationText } from "./format";
import type { Drag, Param, PlaneItem, Readout, SpaceItem, Spot, Vec, VecFn } from "./types";

type Item = PlaneItem | SpaceItem;
type Graph = { f: Fn; dims: 2 | 3 };
/** 能拖的点，和它所在的曲线或曲面。 */
type Mover = { at: VecFn; drag: Drag; graph: Graph };

const close = (a: Vec, b: Vec, tol = 1e-3) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= tol * Math.max(1, Math.abs(b[i])));
const length = (v: Vec) => Math.hypot(...v);
const minus = (a: Vec, b: Vec) => a.map((v, i) => v - b[i]);

function parallel(a: Vec, b: Vec): boolean {
  const size = length(a) * length(b);
  return size > 1e-12 && Math.abs(Math.abs(a.reduce((sum, v, i) => sum + v * b[i], 0)) / size - 1) < 1e-5;
}

/** 曲线、曲面在 p 处的法向量：曲面是 (z_x, z_y, −1)，曲线是 (y′, −1)。 */
function normalAt({ f, dims }: Graph, env: Env, p: Vec): Vec {
  const dx = derivative((x) => f(dims === 3 ? { ...env, x, y: p[1] } : { ...env, x }), p[0]);
  return dims === 3 ? [dx, derivative((y) => f({ ...env, x: p[0], y }), p[1]), -1] : [dx, -1];
}

function graphsOf(c: Compiler, raw: Dict[]): Graph[] {
  return raw.flatMap((item): Graph[] => {
    const type = asText(item.type)?.toLowerCase();
    try {
      if (c.dims === 3 && type === "surface" && c.has(item.z) && !c.has(item.x)) return [{ f: c.graph(item.z, ["x", "y"]), dims: 3 }];
      if (c.dims === 2 && (type === "curve" || type === "function") && c.has(item.y) && !c.has(item.x)) return [{ f: c.graph(item.y, ["x"]), dims: 2 }];
    } catch {
      // 这样东西本身读不懂，编译时已经记过了。
    }
    return [];
  });
}

export type Followed = { items: Item[]; readouts: Readout[] };

export function followDrags(c: Compiler, raw: Dict[], compiled: Item[], readouts: Readout[], params: Param[], homeParams: Record<string, number>): Followed {
  const env = c.env(homeParams);
  // 应用自动补的切点：老师自己也放了一个，就用老师的。
  const items = compiled.filter((item) => !(item.type === "point" && item.auto && compiled.some((other) => other !== item && other.type === "point" && !other.auto && sameDrag(other.drag, item.drag) && close(other.at(env), item.at(env)))));
  const graphs = graphsOf(c, raw);
  const movers = items.flatMap((item): Mover[] => {
    if (item.type !== "point" || !item.drag) return [];
    const p = item.at(env);
    const graph = graphs.find(({ f, dims }) => close([f(dims === 3 ? { ...env, x: p[0], y: p[1] } : { ...env, x: p[0] })], [p[dims - 1]]));
    return graph ? [{ at: item.at, drag: item.drag, graph }] : [];
  });
  const elsewhere = params.map((param) => ({ name: param.name, env: c.env({ ...homeParams, [param.name]: param.home + (param.max - param.home > param.home - param.min ? 0.37 : -0.37) * Math.max(param.max - param.home, param.home - param.min) }) }));
  const fixed = (at: VecFn, drag?: Drag) => elsewhere.every((other) => (drag && !drag.includes(other.name)) || close(at(other.env), at(env), 1e-9));

  let tangent: { at: VecFn; normal: VecFn } | null = null;
  let bound = false;
  const out = items.map((item): Item => {
    if (item.type === "patch") {
      const [p, n] = [item.at(env), item.normal(env)];
      const mover = movers.find(({ at, graph }) => parallel(n, normalAt(graph, env, at(env))) && Math.abs(minus(at(env), p).reduce((sum, v, i) => sum + v * n[i], 0)) < 1e-3 * length(n));
      let next = item;
      if (mover && fixed(item.at, mover.drag) && fixed(item.normal, mover.drag)) {
        next = { ...item, at: mover.at, normal: (e) => normalAt(mover.graph, e, mover.at(e)) };
        bound = true;
      }
      if ((mover || item.touch) && !(fixed(next.at) && fixed(next.normal))) {
        tangent ??= { at: next.at, normal: next.normal };
        if (next.label && /[=＝]/.test(next.label)) next = { ...next, label: "切平面" };
      }
      return next;
    }
    if (item.type === "line") {
      const [p, dir] = [item.at(env), item.dir(env)];
      for (const mover of movers) {
        const here = mover.at(env);
        const away = minus(here, p);
        if (!(length(away) < 1e-3 || parallel(away, dir)) || !fixed(item.at, mover.drag) || !fixed(item.dir, mover.drag)) continue;
        const n = normalAt(mover.graph, env, here);
        const follow = (turn: (v: Vec) => Vec) => ({ ...item, ...(item.label && /[=＝]/.test(item.label) ? { label: "" } : {}), at: mover.at, dir: (e: Env) => turn(normalAt(mover.graph, e, mover.at(e))) });
        if (parallel(dir, n)) return follow((v) => v);
        if (mover.graph.dims === 2 && parallel(dir, [1, n[0]])) {
          bound = true;
          tangent ??= { at: mover.at, normal: (e) => normalAt(mover.graph, e, mover.at(e)) };
          return follow(([slope]) => [1, slope]);
        }
      }
      return item;
    }
    return followEnds(item, movers, env, fixed);
  });

  const moving = tangent as { at: VecFn; normal: VecFn } | null;
  if (!moving) return { items: out, readouts };
  const subject = c.dims === 3 ? /切平面|法向量|法线/ : /切线/;
  const computed = (line: Readout) => line.parts.some((part) => !("text" in part));
  // 切平面会动了，写死的方程、法向量就不能再留着；平面图里只有应用改过的才管。
  const kept = c.dims === 3 || bound ? readouts.filter((line) => computed(line) || !subject.test(textOf(line)) || !/\d/.test(textOf(line))) : readouts;
  const told = kept.some((line) => computed(line) && (c.dims === 3 ? /切平面.*=/ : /切线.*=/).test(textOf(line)));
  if (told || (c.dims === 2 && !bound)) return { items: out, readouts: kept };
  return { items: out, readouts: [{ color: "green", parts: [{ write: (e) => equationText(moving.at(e), moving.normal(e)) }] }, ...kept] };
}

const textOf = (line: Readout) => line.parts.map((part) => ("text" in part ? part.text : "")).join("");
const sameDrag = (a: Drag | undefined, b: Drag | undefined) => !!a && !!b && [...a].sort().join() === [...b].sort().join();

/** 从点出发的法向量箭头，和点到坐标轴、底面的投影线。 */
function followEnds(item: Item, movers: Mover[], env: Env, fixed: (at: VecFn, drag?: Drag) => boolean): Item {
  if (item.type !== "segment" && !(item.type === "path" && item.straight)) return item;
  const ends: [VecFn, VecFn] = item.type === "segment" ? [item.from, item.to] : [(e) => item.at(e, 0), (e) => item.at(e, 1)];
  const homes = ends.map((end) => end(env));
  for (const mover of movers) {
    const here = mover.at(env);
    const k = homes.findIndex((p) => close(p, here));
    if (k < 0 || !ends.every((end) => fixed(end, mover.drag))) continue;
    const other = homes[1 - k];
    const step = minus(other, here);
    const n = normalAt(mover.graph, env, here);
    let far: VecFn | null = null;
    if (parallel(step, n)) {
      const sign = Math.sign(step.reduce((sum, v, i) => sum + v * n[i], 0));
      far = (e) => {
        const p = mover.at(e);
        const m = normalAt(mover.graph, e, p);
        return p.map((v, i) => v + (sign * length(step) * m[i]) / length(m));
      };
    } else if (step.filter((v) => Math.abs(v) > 1e-6).length === 1 && other.some((v, i) => v === 0 && step[i] !== 0)) {
      far = (e) => mover.at(e).map((v, i) => (step[i] === 0 ? v : 0));
    }
    if (!far) continue;
    const [from, to] = k === 0 ? [mover.at, far] : [far, mover.at];
    if (item.type === "segment") return { ...item, from, to };
    return { ...item, at: (e, t) => {
      const b = to(e);
      return from(e).map((v, i) => v + (b[i] - v) * t);
    } };
  }
  return item;
}

/** 按钮写着“看 A”，就真的把点送到 A；这个点到不了那里的，去掉按钮，免得骗人。 */
export function checkSpots(c: Compiler, items: Item[], spots: Spot[], params: Param[], homeParams: Record<string, number>): Spot[] {
  const env = c.env(homeParams);
  const places = items.flatMap((item) => (item.type === "point" && !item.drag && item.label ? [{ names: namesOf(item.label), at: item.at }] : []));
  const movers = items.flatMap((item) => (item.type === "point" && item.drag ? [{ at: item.at, drag: item.drag }] : []));
  if (movers.length !== 1) return spots;
  const [{ at, drag }] = movers;
  return spots.filter((spot) => {
    if (!drag.some((name) => name in spot.params)) return true;
    const named = places.filter(({ names }) => names.some((name) => mentions(spot.label, name)));
    if (named.length !== 1) return true;
    const target = named[0].at(env);
    const missBy = (values: Record<string, number>) => length(minus(at(c.env({ ...homeParams, ...spot.params, ...values })), target));
    if (missBy({}) < 0.02 * Math.max(1, length(target))) return true;
    const found = reach(params.filter((param) => drag.includes(param.name)), missBy);
    if (!found) {
      c.skip(`按钮“${spot.label}”`, new Error("能拖的点到不了那里"));
      return false;
    }
    Object.assign(spot.params, found);
    return true;
  });
}

function namesOf(label: string): string[] {
  const letter = /^([A-Z](?:_?\d)?)(?![A-Za-z])/.exec(label)?.[1];
  const place = /[（(][^()（）]*,[^()（）]*[)）]/.exec(label)?.[0];
  return [label, letter, place].filter((name): name is string => !!name);
}

function mentions(text: string, name: string): boolean {
  const plain = (value: string) => value.replace(/\s/g, "");
  const at = plain(text).indexOf(plain(name));
  if (at < 0) return false;
  return !/[A-Za-z]/.test(name) || !/[A-Za-z\d]/.test(plain(text)[at + plain(name).length] ?? "");
}

/** 在参数范围里找能让 missBy 变成 0 的值：先撒网，再逐步收紧。 */
function reach(params: Param[], missBy: (values: Record<string, number>) => number): Record<string, number> | null {
  let best = { miss: Number.POSITIVE_INFINITY, values: {} as Record<string, number> };
  const scan = (centers: Record<string, number>, share: number, steps: number) => {
    const lists = params.map((param) => Array.from({ length: steps + 1 }, (_, i) => Math.min(param.max, Math.max(param.min, centers[param.name] + (param.max - param.min) * share * (i / steps - 0.5)))));
    for (const a of lists[0]) {
      for (const b of lists[1] ?? [0]) {
        const values = { [params[0].name]: a, ...(params[1] ? { [params[1].name]: b } : {}) };
        const miss = missBy(values);
        if (miss < best.miss) best = { miss, values };
      }
    }
  };
  if (!params.length) return null;
  scan(Object.fromEntries(params.map((param) => [param.name, (param.min + param.max) / 2])), 1, 40);
  for (let share = 0.1; share > 1e-8; share /= 5) scan(best.values, share, 10);
  if (best.miss > 1e-3) return null;
  return Object.fromEntries(Object.entries(best.values).map(([name, value]) => [name, Math.abs(value - Number(value.toFixed(4))) < 1e-5 ? Number(value.toFixed(4)) : value]));
}
