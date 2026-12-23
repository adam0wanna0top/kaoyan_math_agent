/**
 * 拖图：手指按在哪样东西上、拖到这里该把参数改成多少。
 *
 * 能拖的东西都是“位置由参数算出来”的，所以反过来找：让那个点（或那条线）离手指最近的
 * 参数值就是新值。点只会沿老师定的路走，不会在空间里乱飘。
 */
import { itemRuns, planeFrame } from "./plane";
import { clamp, type Prim } from "./scene";
import { segmentDistance } from "./labels";
import { type Camera, cameraOf, clampEl, fitOf, projectPoint } from "./space";
import type { Drag, FigureModel, FigureState, Param, PlaneItem, SpaceModel, Vec } from "./types";

export type Size = { w: number; h: number };
export type Grab =
  | { what: "turn"; from: FigureState; x: number; y: number; /** 按在变灰的点上：没拖动就松手，当成点它。 */ stiff?: Drag }
  | { what: "item"; index: number; drag: Drag; dx: number; dy: number };

const POINT_REACH = 28;
const LINE_REACH = 18;
/** 一两个参数一起动时，在屏幕上摊开得太小就不好拖。 */
const STIFF_PATH = 0.35;
const STIFF_FACE = 0.08;

type Params = Record<string, number>;
const paramsOf = (model: FigureModel, drag: Drag): Param[] => drag.map((name) => model.params.find((p) => p.name === name)).filter((p): p is Param => !!p);

function snapTo(param: Param, value: number): number {
  const near = param.snaps.find((s) => Math.abs(s.at - value) < (param.max - param.min) * 0.012);
  return near ? near.at : value;
}
export function setParam(param: Param, value: number): number {
  return snapTo(param, clamp(value, param.min, param.max));
}

function pointAt(model: FigureModel, index: number, params: Params): Vec | null {
  const item = model.items[index];
  if (item?.type !== "point") return null;
  const p = item.at(model.env(params));
  return p.every(Number.isFinite) ? p : null;
}

/** 点在屏幕上的位置，随参数变。 */
function screenOf(model: FigureModel, state: FigureState, size: Size, index: number): (params: Params) => [number, number] | null {
  if (model.kind === "plane") {
    const { X, Y } = planeFrame(model, size.w, size.h);
    return (params) => {
      const p = pointAt(model, index, params);
      return p && [X(p[0]), Y(p[1])];
    };
  }
  const camera = cameraOf(model, state, size.w, size.h);
  return (params) => {
    const p = pointAt(model, index, params);
    if (!p) return null;
    const [x, y] = projectPoint(model, camera, p);
    return [x, y];
  };
}

function runsDistance(runs: number[][], x: number, y: number): { d: number; at: [number, number] } {
  let best = { d: Number.POSITIVE_INFINITY, at: [x, y] as [number, number] };
  for (const pts of runs) {
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const d = segmentDistance(x, y, pts[i], pts[i + 1], pts[i + 2], pts[i + 3]);
      if (d >= best.d) continue;
      const [dx, dy] = [pts[i + 2] - pts[i], pts[i + 3] - pts[i + 1]];
      const t = clamp(((x - pts[i]) * dx + (y - pts[i + 1]) * dy) / (dx * dx + dy * dy || 1), 0, 1);
      best = { d, at: [pts[i] + dx * t, pts[i + 1] + dy * t] };
    }
  }
  return best;
}

// ---------- 这个角度好不好拖 ----------

/** 参数各动一点，点在空间里往哪走。 */
function tangents(model: SpaceModel, index: number, drag: Drag, params: Params): { at: Vec; dirs: Vec[] } | null {
  const { world } = fitOf(model);
  const base = pointAt(model, index, params);
  if (!base) return null;
  const at = world.toWorld(base);
  const dirs: Vec[] = [];
  for (const param of paramsOf(model, drag)) {
    const step = (param.max - param.min) * 1e-4 * (params[param.name] + (param.max - param.min) * 1e-4 > param.max ? -1 : 1);
    const next = pointAt(model, index, { ...params, [param.name]: params[param.name] + step });
    if (!next) return null;
    dirs.push(world.toWorld(next).map((v, k) => (v - at[k]) / step));
  }
  return { at, dirs };
}

/** 1 是正对着、最好拖，0 是正好戳向眼睛。两个参数时带正负号，表示看到的是曲面哪一面。 */
function openness(model: SpaceModel, state: FigureState, to: Vec, index: number, drag: Drag, params: Params = state.params): number {
  const t = tangents(model, index, drag, params);
  if (!t) return 1;
  if (t.dirs.length === 1) {
    const [d] = t.dirs;
    const length = Math.hypot(...d);
    if (length < 1e-9) return 1;
    const along = (d[0] * to[0] + d[1] * to[1] + d[2] * to[2]) / length;
    return Math.sqrt(Math.max(0, 1 - along * along));
  }
  const [a, b] = t.dirs;
  const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const length = Math.hypot(...n);
  return length < 1e-12 ? 0 : (n[0] * to[0] + n[1] * to[1] + n[2] * to[2]) / length;
}
const isStiff = (open: number, drag: Drag) => Math.abs(open) < (drag.length > 1 ? STIFF_FACE : STIFF_PATH);

/** 这个角度下不好拖的点，按拖动的参数名记。 */
export function stiffDrags(model: FigureModel, state: FigureState, size: Size): Map<string, { index: number; drag: Drag; label: string }> {
  const out = new Map<string, { index: number; drag: Drag; label: string }>();
  if (model.kind !== "space") return out;
  const { to } = cameraOf(model, state, size.w, size.h);
  model.items.forEach((item, index) => {
    if (item.type !== "point" || !item.drag) return;
    if (isStiff(openness(model, state, to, index, item.drag), item.drag)) out.set(item.drag.join(), { index, drag: item.drag, label: item.label ?? "" });
  });
  return out;
}

/** 离现在最近的、好拖的角度。 */
export function easierAngle(model: SpaceModel, state: FigureState, size: Size, index: number, drag: Drag): { az: number; el: number } | null {
  const good = drag.length > 1 ? 0.4 : 0.8;
  let best: { cost: number; az: number; el: number } | null = null;
  for (let e = -12; e <= 12; e += 1) {
    for (let a = -36; a <= 36; a += 1) {
      const el = clamp(state.el + e * 5, 8, 60);
      const next = { ...state, az: state.az + a * 5, el };
      const cost = Math.abs(a) + Math.abs(el - state.el) / 5;
      if (best && cost >= best.cost) continue;
      const { to } = cameraOf(model, next, size.w, size.h);
      if (Math.abs(openness(model, next, to, index, drag)) > good) best = { cost, az: next.az, el };
    }
  }
  return best && { az: best.az, el: best.el };
}

/** 立体图上，点能走的路用淡绿色粗线标出来。 */
export function railPrims(model: FigureModel, state: FigureState, size: Size, stiff: ReadonlyMap<string, unknown>, dragging: string | null): Prim[] {
  if (model.kind !== "space") return [];
  const env = model.env(state.params);
  const out: Prim[] = [];
  model.items.forEach((item, index) => {
    if (item.type !== "point" || item.drag?.length !== 1 || stiff.has(item.drag.join()) || (item.when && !item.when(env))) return;
    const [param] = paramsOf(model, item.drag);
    const at = screenOf(model, state, size, index);
    const pts: number[] = [];
    for (let i = 0; i <= 40; i += 1) {
      const p = at({ ...state.params, [param.name]: param.min + ((param.max - param.min) * i) / 40 });
      if (p) pts.push(...p);
    }
    out.push({ t: "line", pts, color: `rgba(15,123,108,${dragging === item.drag.join() ? 0.34 : 0.18})`, width: 11 });
  });
  return out;
}

// ---------- 按下 ----------

/** 手指按在 (x, y)：拖哪样东西；平面图按在空白处返回 null，让对话去滑。 */
export function grabAt(model: FigureModel, state: FigureState, size: Size, x: number, y: number): Grab | null {
  const env = model.env(state.params);
  let best: { index: number; drag: Drag; d: number; at: [number, number] } | null = null;
  model.items.forEach((item, index) => {
    if (item.type !== "point" || !item.drag || (item.when && !item.when(env))) return;
    const p = screenOf(model, state, size, index)(state.params);
    if (!p) return;
    const d = Math.hypot(p[0] - x, p[1] - y);
    if (d < POINT_REACH && (!best || d < best.d)) best = { index, drag: item.drag, d, at: p };
  });
  const found = best as { index: number; drag: Drag; d: number; at: [number, number] } | null;
  if (model.kind === "space") {
    if (found && !stiffDrags(model, state, size).has(found.drag.join())) return { what: "item", index: found.index, drag: found.drag, dx: found.at[0] - x, dy: found.at[1] - y };
    return { what: "turn", from: state, x, y, ...(found ? { stiff: found.drag } : {}) };
  }
  if (found) return { what: "item", index: found.index, drag: found.drag, dx: found.at[0] - x, dy: found.at[1] - y };
  const frame = planeFrame(model, size.w, size.h);
  let line: Grab | null = null;
  let nearest = LINE_REACH;
  model.items.forEach((item: PlaneItem, index) => {
    if (!("drag" in item) || !item.drag || item.type === "point" || (item.when && !item.when(env))) return;
    const { d, at } = runsDistance(itemRuns(item, env, frame, size.w, size.h), x, y);
    if (d >= nearest) return;
    nearest = d;
    line = { what: "item", index, drag: item.drag, dx: at[0] - x, dy: at[1] - y };
  });
  return line;
}

// ---------- 拖动 ----------

/** 一个参数：先粗扫一遍，再在最好的位置附近细找。 */
function solveOne(param: Param, now: number, distance: (value: number) => number): number {
  const span = param.max - param.min;
  // 两处一样近时留在原来那处，曲线自己绕回来也不会跳。
  const cost = (value: number) => distance(value) + (3 * Math.abs(value - now)) / span;
  let best = now;
  let bestCost = cost(now);
  const probe = (value: number) => {
    const v = clamp(value, param.min, param.max);
    const c = cost(v);
    if (c < bestCost) {
      best = v;
      bestCost = c;
    }
  };
  for (let i = 0; i <= 48; i += 1) probe(param.min + (span * i) / 48);
  for (let step = span / 48; step > span * 2e-5; step /= 2) {
    const center = best;
    probe(center - step);
    probe(center + step);
  }
  return best;
}

/** 两个参数：从现在的位置一小步一小步走过去；走到曲面的轮廓边上就停住。 */
function solveTwo(params: [Param, Param], now: Params, at: (p: Params) => [number, number] | null, target: [number, number], allowed: (p: Params) => boolean): { params: Params; edge: boolean } {
  let current = now;
  let edge = false;
  const names = params.map((p) => p.name);
  const spans = params.map((p) => p.max - p.min);
  for (let round = 0; round < 16; round += 1) {
    const here = at(current);
    if (!here) break;
    const r = [target[0] - here[0], target[1] - here[1]];
    if (Math.hypot(r[0], r[1]) < 0.1) break;
    const J = names.map((name, k) => {
      const h = spans[k] * 1e-4 * (current[name] + spans[k] * 1e-4 > params[k].max ? -1 : 1);
      const next = at({ ...current, [name]: current[name] + h });
      return next ? [(next[0] - here[0]) / h, (next[1] - here[1]) / h] : [0, 0];
    });
    const det = J[0][0] * J[1][1] - J[1][0] * J[0][1];
    // 贴着轮廓时矩阵快要奇异，加一点阻尼，步子才不会飞。
    const damp = 1e-3 * (Math.hypot(...J[0]) * Math.hypot(...J[1]) + 1e-12);
    const inverse = det / (det * det + damp * damp);
    let step = [(r[0] * J[1][1] - r[1] * J[1][0]) * inverse, (J[0][0] * r[1] - J[0][1] * r[0]) * inverse];
    const blocked = names.map((name, k) => (current[name] >= params[k].max - 1e-12 && step[k] > 0) || (current[name] <= params[k].min + 1e-12 && step[k] < 0));
    if (blocked[0] !== blocked[1]) {
      // 一个已经到头：只动另一个，走到离手指最近的地方。
      const free = blocked[0] ? 1 : 0;
      const [jx, jy] = J[free];
      step = free ? [0, (jx * r[0] + jy * r[1]) / (jx * jx + jy * jy || 1)] : [(jx * r[0] + jy * r[1]) / (jx * jx + jy * jy || 1), 0];
    }
    const size = Math.max(Math.abs(step[0]) / spans[0], Math.abs(step[1]) / spans[1]);
    let scale = size > 0.12 ? 0.12 / size : 1;
    let moved = false;
    for (let tries = 0; tries < 6; tries += 1) {
      const next = { ...current };
      names.forEach((name, k) => {
        next[name] = clamp(current[name] + step[k] * scale, params[k].min, params[k].max);
      });
      if (allowed(next)) {
        moved = names.some((name, k) => Math.abs(next[name] - current[name]) > spans[k] * 1e-6);
        current = next;
        break;
      }
      edge = true;
      scale /= 2;
    }
    if (!moved) break;
  }
  return { params: current, edge };
}

export type DragResult = { state: FigureState; /** 到了曲面看得见的边缘，拖不过去了。 */ edge: boolean };

export function dragTo(model: FigureModel, state: FigureState, size: Size, grab: Grab, x: number, y: number): DragResult {
  if (grab.what === "turn") {
    return { edge: false, state: { ...state, az: grab.from.az - (x - grab.x) * 0.63, el: clampEl(grab.from.el + (y - grab.y) * 0.63) } };
  }
  const params = paramsOf(model, grab.drag);
  const target: [number, number] = [x + grab.dx, y + grab.dy];
  const item = model.items[grab.index];
  const [first, second] = params;
  if (!first) return { state, edge: false };
  if (item.type === "point" && second) {
    const at = screenOf(model, state, size, grab.index);
    let allowed = (_: Params) => true;
    if (model.kind === "space") {
      const { to }: Camera = cameraOf(model, state, size.w, size.h);
      const side = Math.sign(openness(model, state, to, grab.index, grab.drag));
      allowed = (p) => openness(model, state, to, grab.index, grab.drag, p) * side > STIFF_FACE + 0.02;
    }
    const solved = solveTwo([first, second], state.params, at, target, allowed);
    const next = { ...solved.params };
    for (const param of params) next[param.name] = setParam(param, next[param.name]);
    return { state: { ...state, params: allowed(next) ? next : solved.params }, edge: solved.edge };
  }
  let distance: (value: number) => number;
  if (item.type === "point") {
    const at = screenOf(model, state, size, grab.index);
    distance = (value) => {
      const p = at({ ...state.params, [first.name]: value });
      return p ? Math.hypot(p[0] - target[0], p[1] - target[1]) : 1e6;
    };
  } else {
    if (model.kind !== "plane") return { state, edge: false };
    const frame = planeFrame(model, size.w, size.h);
    distance = (value) => Math.min(1e6, runsDistance(itemRuns(item as PlaneItem, model.env({ ...state.params, [first.name]: value }), frame, size.w, size.h), target[0], target[1]).d);
  }
  return { edge: false, state: { ...state, params: { ...state.params, [first.name]: setParam(first, solveOne(first, state.params[first.name], distance)) } } };
}
