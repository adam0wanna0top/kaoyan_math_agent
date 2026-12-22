/** 平面图：把编译好的图算成一帧画面，并给出屏幕和数学坐标的换算。 */
import type { Env } from "./expr";
import { tidy } from "./format";
import { LabelLayout } from "./labels";
import { clamp, INK, niceTicks, type Prim, rgba, type Scene, TEXT_INK, textScale } from "./scene";
import type { FigureState, PlaneItem, PlaneModel, Vec } from "./types";

export type PlaneFrame = { X: (x: number) => number; Y: (y: number) => number; x: (px: number) => number; y: (py: number) => number; x0: number; x1: number; y0: number; y1: number };

const PAD = 8;

export function planeFrame(model: PlaneModel, w: number, h: number): PlaneFrame {
  let [x0, x1] = model.view.x;
  let [y0, y1] = model.view.y;
  let sx = (w - PAD * 2) / (x1 - x0);
  let sy = (h - PAD * 2) / (y1 - y0);
  // 圆要画成圆；两个方向本来就差不多时也用同一个比例。
  if (model.equal || Math.max(sx, sy) / Math.min(sx, sy) < 1.5) {
    const s = Math.min(sx, sy);
    const growX = (w - PAD * 2) / s - (x1 - x0);
    const growY = (h - PAD * 2) / s - (y1 - y0);
    x0 -= growX / 2;
    x1 += growX / 2;
    y0 -= growY / 2;
    y1 += growY / 2;
    sx = s;
    sy = s;
  }
  return {
    X: (x) => PAD + (x - x0) * sx, Y: (y) => h - PAD - (y - y0) * sy,
    x: (px) => (px - PAD) / sx + x0, y: (py) => (h - PAD - py) / sy + y0,
    x0: x0 - PAD / sx, x1: x1 + PAD / sx, y0: y0 - PAD / sy, y1: y1 + PAD / sy,
  };
}

const visible = (item: PlaneItem, env: Env) => !item.when || !!item.when(env);
const finite = (p: Vec) => p.every(Number.isFinite);

function setVar(env: Env, name: string, value: number, body: () => number): number {
  const old = env[name];
  env[name] = value;
  const out = body();
  if (old === undefined) delete env[name];
  else env[name] = old;
  return out;
}

/** 一样东西此刻在屏幕上的折线（曲线断开时有好几段）。拖线、摆标签也用它。 */
export function itemRuns(item: PlaneItem, env: Env, frame: PlaneFrame, w: number, h: number): number[][] {
  const { X, Y } = frame;
  const far = (v: number) => clamp(v, -4 * (w + h), 4 * (w + h));
  if (item.type === "segment") {
    const [a, b] = [item.from(env), item.to(env)];
    return finite(a) && finite(b) ? [[X(a[0]), Y(a[1]), X(b[0]), Y(b[1])]] : [];
  }
  if (item.type === "line") {
    const at = item.at(env);
    const dir = item.dir(env);
    if (!finite(at) || !finite(dir)) return [];
    const [px, py, dx, dy] = [X(at[0]), Y(at[1]), X(at[0] + dir[0]) - X(at[0]), Y(at[1] + dir[1]) - Y(at[1])];
    const length = Math.hypot(dx, dy);
    if (!(length > 1e-9)) return [];
    const reach = Math.hypot(px, py) + 2 * (w + h);
    const [ux, uy] = [(dx / length) * reach, (dy / length) * reach];
    return clipToBox(px - ux, py - uy, px + ux, py + uy, w, h);
  }
  if (item.type === "param") {
    const [a, b] = [item.range[0](env), item.range[1](env)];
    const steps = 240;
    return trace(steps, (i) => {
      const t = a + ((b - a) * i) / steps;
      const x = setVar(env, item.variable, t, () => item.x(env));
      const y = setVar(env, item.variable, t, () => item.y(env));
      return [far(X(x)), far(Y(y))];
    }, w + h);
  }
  if (item.type === "graph") {
    const alongX = item.of === "x";
    const [lo, hi] = alongX ? [frame.x0, frame.x1] : [frame.y0, frame.y1];
    const from = item.range ? Math.max(lo, item.range[0](env)) : lo;
    const to = item.range ? Math.min(hi, item.range[1](env)) : hi;
    if (!(to > from)) return [];
    const at = (t: number): [number, number] => {
      const v = setVar(env, item.of, t, () => item.f(env));
      return alongX ? [X(t), far(Y(v))] : [far(X(v)), Y(t)];
    };
    const steps = clamp(Math.round((alongX ? w : h) / 2), 120, 500);
    return trace(steps, (i) => at(from + ((to - from) * i) / steps), alongX ? h : w, (a, b) => {
      // 从没有定义走到有定义：二分找到边上，曲线才不会差一截（例如 √x 的起点）。
      let bad = from + ((to - from) * a) / steps;
      let good = from + ((to - from) * b) / steps;
      for (let k = 0; k < 24; k += 1) {
        const mid = (bad + good) / 2;
        if (at(mid).every(Number.isFinite)) good = mid;
        else bad = mid;
      }
      return at(good);
    });
  }
  return [];
}

function clipToBox(ax: number, ay: number, bx: number, by: number, w: number, h: number): number[][] {
  let [t0, t1] = [0, 1];
  const [dx, dy] = [bx - ax, by - ay];
  for (const [p, q] of [[-dx, ax + 2], [dx, w + 2 - ax], [-dy, ay + 2], [dy, h + 2 - ay]]) {
    if (p === 0) {
      if (q < 0) return [];
    } else if (p < 0) t0 = Math.max(t0, q / p);
    else t1 = Math.min(t1, q / p);
  }
  return t0 < t1 ? [[ax + dx * t0, ay + dy * t0, ax + dx * t1, ay + dy * t1]] : [];
}

/** 连成折线；没定义的地方和竖直渐近线处断开。 */
function trace(steps: number, at: (i: number) => [number, number], jump: number, edge?: (bad: number, good: number) => [number, number]): number[][] {
  const runs: number[][] = [];
  let run: number[] = [];
  let was = false;
  const close = () => {
    if (run.length > 2) runs.push(run);
    run = [];
  };
  for (let i = 0; i <= steps; i += 1) {
    const [x, y] = at(i);
    const ok = Number.isFinite(x) && Number.isFinite(y);
    if (ok) {
      if (!was && i > 0 && edge) run.push(...edge(i - 1, i));
      const n = run.length;
      if (n && Math.hypot(x - run[n - 2], y - run[n - 1]) > jump * 1.5) close();
      run.push(x, y);
    } else if (was) {
      if (edge) run.push(...edge(i, i - 1));
      close();
    }
    was = ok;
  }
  close();
  return runs;
}

/** 填色区域的边界（屏幕坐标）。 */
function regionPolygon(item: PlaneItem, env: Env, { X, Y }: PlaneFrame): number[] {
  if (item.type === "polygon") return item.points.map((p) => p(env)).filter(finite).flatMap((p) => [X(p[0]), Y(p[1])]);
  const steps = 96;
  const near: number[] = [];
  const back: number[] = [];
  if (item.type === "between") {
    const [a, b] = [item.range[0](env), item.range[1](env)];
    for (let i = 0; i <= steps; i += 1) {
      const t = a + ((b - a) * i) / steps;
      const low = setVar(env, item.along, t, () => item.low(env));
      const high = setVar(env, item.along, t, () => item.high(env));
      if (!Number.isFinite(low) || !Number.isFinite(high)) continue;
      const [p, q] = item.along === "x" ? [[X(t), Y(low)], [X(t), Y(high)]] : [[X(low), Y(t)], [X(high), Y(t)]];
      near.push(...p);
      back.unshift(...q);
    }
  } else if (item.type === "polar") {
    const [a, b] = [item.theta[0](env), item.theta[1](env)];
    for (let i = 0; i <= steps; i += 1) {
      const t = a + ((b - a) * i) / steps;
      const low = setVar(env, "theta", t, () => item.low(env));
      const high = setVar(env, "theta", t, () => item.high(env));
      if (!Number.isFinite(low) || !Number.isFinite(high)) continue;
      near.push(X(high * Math.cos(t)), Y(high * Math.sin(t)));
      back.unshift(X(low * Math.cos(t)), Y(low * Math.sin(t)));
    }
  }
  return near.concat(back);
}

/** 没给画多大范围时，按点、线段和区域估一个。 */
export function autoPlaneView(items: PlaneItem[], env: Env): { x: [number, number]; y: [number, number] } {
  const xs: number[] = [0];
  const ys: number[] = [0];
  const see = (p: Vec) => {
    if (finite(p)) {
      xs.push(p[0]);
      ys.push(p[1]);
    }
  };
  const id: PlaneFrame = { X: (x) => x, Y: (y) => y, x: (x) => x, y: (y) => y, x0: 0, x1: 0, y0: 0, y1: 0 };
  for (const item of items) {
    if (item.type === "point" || item.type === "text") see(item.at(env));
    else if (item.type === "segment") [item.from(env), item.to(env)].forEach(see);
    else if (item.type === "between" || item.type === "polar" || item.type === "polygon") {
      const pts = regionPolygon(item, env, id);
      for (let i = 0; i < pts.length; i += 8) see([pts[i], pts[i + 1]]);
    } else if (item.type === "param") {
      const [a, b] = [item.range[0](env), item.range[1](env)];
      for (let i = 0; i <= 24; i += 1) {
        const t = a + ((b - a) * i) / 24;
        see([setVar(env, item.variable, t, () => item.x(env)), setVar(env, item.variable, t, () => item.y(env))]);
      }
    }
  }
  const spread = (list: number[]): [number, number] => {
    const [lo, hi] = [Math.min(...list), Math.max(...list)];
    if (hi - lo < 1e-6) return [lo - 3, hi + 3];
    const pad = (hi - lo) * 0.25;
    return [lo - pad, hi + pad];
  };
  const x = spread(xs);
  for (const item of items) {
    if (item.type !== "graph" || item.of !== "x") continue;
    const values = Array.from({ length: 41 }, (_, i) => setVar(env, "x", x[0] + ((x[1] - x[0]) * i) / 40, () => item.f(env))).filter(Number.isFinite).sort((a, b) => a - b);
    // 去掉两头的极端值，免得渐近线附近把图压扁。
    if (values.length) ys.push(values[Math.floor(values.length * 0.12)], values[Math.floor(values.length * 0.88)]);
  }
  return { x, y: spread(ys) };
}

function arrowHead(pts: number[], size: number): number[] {
  const n = pts.length;
  const [x, y] = [pts[n - 2], pts[n - 1]];
  let i = n - 4;
  while (i > 0 && Math.hypot(pts[i] - x, pts[i + 1] - y) < size) i -= 2;
  const length = Math.hypot(x - pts[i], y - pts[i + 1]);
  if (length < 4) return [];
  const [ux, uy] = [(x - pts[i]) / length, (y - pts[i + 1]) / length];
  return [x, y, x - ux * size - uy * size * 0.45, y - uy * size + ux * size * 0.45, x - ux * size + uy * size * 0.45, y - uy * size - ux * size * 0.45];
}
export { arrowHead };

export function renderPlane(model: PlaneModel, state: FigureState, w: number, h: number, dragging: string | null = null): Scene {
  const env = model.env(state.params);
  const frame = planeFrame(model, w, h);
  const { X, Y } = frame;
  const k = textScale(w);
  const fills: Prim[] = [];
  const lines: Prim[] = [];
  const dots: Prim[] = [];
  const labels = new LabelLayout(w, h);
  let drawn = 0;

  if (model.axes) drawAxes(model, frame, w, h, k, fills, labels);

  const wishes: Parameters<LabelLayout["add"]>[0][] = [];
  for (const item of model.items) {
    if (!visible(item, env)) continue;
    const ink = INK[item.color];
    if (item.type === "between" || item.type === "polar" || item.type === "polygon") {
      const pts = regionPolygon(item, env, frame);
      if (pts.length < 6) continue;
      drawn += 1;
      fills.push({ t: "fill", pts, color: rgba(item.color, item.opacity ?? 0.18) });
      if (item.type === "polygon" && item.edges) {
        const loop = [...pts, pts[0], pts[1]];
        lines.push({ t: "line", pts: loop, color: ink, width: (item.width ?? 1.8) * k, ...(item.dash ? { dash: [5, 5] } : {}) });
        labels.avoidLine(loop);
      }
      if (item.label) {
        let [cx, cy] = [0, 0];
        for (let i = 0; i < pts.length; i += 2) {
          cx += pts[i];
          cy += pts[i + 1];
        }
        labels.fixed((cx * 2) / pts.length, (cy * 2) / pts.length, item.label, 15 * k, TEXT_INK[item.color]);
      }
      continue;
    }
    if (item.type === "text") {
      const p = item.at(env);
      if (!finite(p)) continue;
      drawn += 1;
      labels.fixed(X(p[0]), Y(p[1]), item.text, 15 * k, TEXT_INK[item.color]);
      continue;
    }
    if (item.type === "point") {
      const p = item.at(env);
      if (!finite(p)) continue;
      const [x, y] = [X(p[0]), Y(p[1])];
      if (Math.abs(x) > 1e5 || Math.abs(y) > 1e5) continue;
      drawn += 1;
      labels.dots.push([x, y]);
      if (item.drag) dots.push({ t: "knob", x, y, off: false, on: dragging === item.drag.join() });
      else dots.push({ t: "dot", x, y, r: 3.6 * k, color: ink, hollow: item.hollow });
      if (item.label && x > -10 && x < w + 10 && y > -10 && y < h + 10) wishes.push({ spots: [[x, y]], text: item.label, size: 16 * k, color: TEXT_INK[item.color], gap: item.drag ? 7 : 1 });
      continue;
    }
    const runs = itemRuns(item, env, frame, w, h);
    if (!runs.length) continue;
    drawn += 1;
    const width = (item.width ?? (item.type === "segment" ? 2.6 : 2.2)) * k;
    for (const pts of runs) {
      lines.push({ t: "line", pts, color: ink, width, ...(item.dash ? { dash: [6, 5] } : {}) });
      if (item.type === "segment" && item.arrow) lines.push({ t: "fill", pts: arrowHead(pts, 9 * k), color: ink });
      labels.avoidLine(pts);
    }
    if (item.label) wishes.push({ spots: labelSpots(runs, w, h), text: item.label, size: 15 * k, color: TEXT_INK[item.color] });
  }
  wishes.forEach((wish) => labels.add(wish));
  return { prims: [...fills, ...lines, ...dots, ...labels.prims], drawn };
}

/** 线的名字放在看得见的那一截上，先试靠末端，再试别处。 */
export function labelSpots(runs: number[][], w: number, h: number): [number, number][] {
  const inside: [number, number][] = [];
  for (const pts of runs) {
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const parts = Math.max(1, Math.ceil(Math.hypot(pts[i + 2] - pts[i], pts[i + 3] - pts[i + 1]) / 10));
      for (let j = 0; j < parts; j += 1) {
        const x = pts[i] + ((pts[i + 2] - pts[i]) * j) / parts;
        const y = pts[i + 1] + ((pts[i + 3] - pts[i + 1]) * j) / parts;
        if (x > 12 && x < w - 12 && y > 12 && y < h - 12) inside.push([x, y]);
      }
    }
  }
  if (!inside.length) return [[pts0(runs, 0), pts0(runs, 1)]];
  return [0.86, 0.94, 0.72, 0.1, 0.25, 0.5].map((f) => inside[Math.floor((inside.length - 1) * f)]);
}
const pts0 = (runs: number[][], i: number) => runs[0]?.[i] ?? 0;

function drawAxes(model: PlaneModel, frame: PlaneFrame, w: number, h: number, k: number, prims: Prim[], labels: LabelLayout): void {
  const { X, Y } = frame;
  const axisY = clamp(Y(0), 12, h - 14);
  const axisX = clamp(X(0), 12, w - 12);
  const color = "#b9b4a8";
  const line = (pts: number[]) => prims.push({ t: "line", pts, color, width: 1.2 * k });
  line([0, axisY, w - 4, axisY]);
  line([axisX, h, axisX, 4]);
  prims.push({ t: "fill", pts: arrowHead([0, axisY, w - 1, axisY], 8 * k), color }, { t: "fill", pts: arrowHead([axisX, h, axisX, 1], 8 * k), color });
  const size = 11 * k;
  const grey = "#8b9097";
  const [nameX, nameY] = model.axisNames;
  labels.fixed(w - 9 * k, axisY + (axisY > h - 24 * k ? -12 : 12) * k, nameX, 14 * k, "#767c83");
  labels.fixed(axisX + (axisX < 26 ? 12 : -12) * k, 10 * k, nameY, 14 * k, "#767c83");
  const below = axisY < h - 20 * k;
  for (const t of niceTicks(frame.x0, frame.x1, w / (74 * k))) {
    const x = X(t);
    if (Math.abs(t) < 1e-9 || x < 12 || x > w - 30 * k) continue;
    line([x, axisY - 2.5, x, axisY + 2.5]);
    prims.push({ t: "label", x, y: axisY + (below ? 11 : -11) * k, text: tidy(t), size, color: grey });
  }
  const left = axisX > 34 * k;
  for (const t of niceTicks(frame.y0, frame.y1, h / (44 * k))) {
    const y = Y(t);
    if (Math.abs(t) < 1e-9 || y < 26 * k || y > h - 8) continue;
    line([axisX - 2.5, y, axisX + 2.5, y]);
    prims.push({ t: "label", x: axisX + (left ? -13 : 13) * k, y, text: tidy(t), size, color: grey });
  }
  // 老师自己标了原点时，不再重复写一个 O。
  const named = model.items.some((item) => item.type === "point" && item.label === "O");
  if (!named && X(0) > 14 && X(0) < w - 14 && Y(0) > 14 && Y(0) < h - 14) prims.push({ t: "label", x: axisX - 8 * k, y: axisY + 11 * k, text: "O", size, color: grey });
}
