/** 立体图：相机、大小、遮挡，算成一帧画面。 */
import { LabelLayout } from "./labels";
import { type Mesh, type MeshPart, type Stroke, type World, buildMesh, worldOf } from "./mesh";
import { arrowHead, labelSpots } from "./plane";
import { DepthRaster, type Triangle } from "./raster";
import { clamp, DEG, INK, type Prim, RGB, rgba, type Scene, TEXT_INK, textScale } from "./scene";
import type { Env } from "./expr";
import type { FigureState, SpaceModel, Vec } from "./types";

export type Fit = { world: World; mid: Vec; halfW: number; halfH: number; reach: number; axes: [Vec, Vec][] };
export type Camera = { P: (p: Vec) => [number, number, number]; to: Vec; scale: number };

const FLOOR_EL = [0, 15, 30, 45];

const fits = new WeakMap<SpaceModel, Fit>();

/** 图该画多大、以哪里为中心：看遍参数的两头和各个角度，转动、拖动时大小就不会变。 */
export function fitOf(model: SpaceModel): Fit {
  const known = fits.get(model);
  if (known) return known;
  const states: FigureState[] = [model.home];
  for (const param of model.params) for (const v of [param.min, param.max]) states.push({ ...model.home, params: { ...model.home.params, [param.name]: v } });
  const collect = (world: World, reach: number) => {
    const points: Vec[] = [];
    states.slice(0, 13).forEach((state) => {
      const mesh = buildMesh(model, state, world, reach);
      for (const part of mesh.parts) {
        const step = Math.max(1, Math.floor(part.tris.length / 400));
        for (let i = 0; i < part.tris.length; i += step) points.push(vertex(part, part.tris[i]));
      }
      for (const stroke of mesh.strokes) for (let i = 0; i < stroke.pts.length; i += Math.max(3, Math.floor(stroke.pts.length / 36) * 3)) points.push([stroke.pts[i], stroke.pts[i + 1], stroke.pts[i + 2]]);
      for (const { at } of mesh.anchors) if (at.every(Number.isFinite)) points.push(at);
    });
    if (model.axes) points.push([0, 0, 0]);
    return points;
  };
  const box = (points: Vec[]) => {
    const lo = [0, 1, 2].map((k) => Math.min(...points.map((p) => p[k])));
    const hi = [0, 1, 2].map((k) => Math.max(...points.map((p) => p[k])));
    return { lo, hi, wide: Math.max(hi[0] - lo[0], hi[1] - lo[1], 1e-6), tall: Math.max(hi[2] - lo[2], 1e-6) };
  };
  let world = worldOf(model, model.zScale ?? 1);
  // 先按 0 量：直线和没写大小的平面要多长由图的大小定，量大小时不能把它们算进去。
  let points = collect(world, 0);
  if (!points.length) points = [[-1, -1, -1], [1, 1, 1]];
  let bounds = box(points);
  const { wide, tall } = bounds;
  // 只有 z = f(x, y) 这类曲面可以压 z；球、棱柱这些压了形状就不对。
  const graphs = model.items.some((item) => item.type === "surface" && item.clip) && !model.items.some((item) => item.type === "faces" || (item.type === "surface" && !item.clip && item.patches.length > 0 && item.grid));
  if (!model.zScale && graphs && model.up === "z" && (tall > wide * 1.15 || tall < wide * 0.3)) world = worldOf(model, tall > wide ? (wide * 1.15) / tall : (wide * 0.3) / tall);
  const size = Math.max(wide, tall * world.scaleZ);
  const reach = size > 1e-3 ? size : 2;
  points = collect(world, reach);
  if (!points.length) points = [[-1, -1, -1], [1, 1, 1]];
  bounds = box(points);
  const { lo, hi } = bounds;
  const pad = reach * 0.16;
  const axes: [Vec, Vec][] = [];
  if (model.axes) {
    for (let k = 0; k < 3; k += 1) {
      const a = [0, 0, 0];
      const b = [0, 0, 0];
      a[k] = Math.min(0, lo[k]) - (lo[k] < -1e-6 ? pad * 0.6 : 0);
      b[k] = Math.max(0, hi[k]) + pad;
      axes.push([a, b]);
      points.push(a, b);
    }
    bounds = box(points);
  }
  const mid = bounds.lo.map((v, k) => (v + bounds.hi[k]) / 2);
  let [halfW, halfH] = [1e-6, 1e-6];
  for (const el of FLOOR_EL) {
    for (let az = 0; az < 360; az += 30) {
      const { P } = cameraAt(az, el, mid, 1, 0, 0);
      for (const p of points) {
        const [x, y] = P(p);
        halfW = Math.max(halfW, Math.abs(x));
        halfH = Math.max(halfH, Math.abs(y));
      }
    }
  }
  const fit = { world, mid, halfW, halfH, reach, axes };
  fits.set(model, fit);
  return fit;
}

/** 平面（多半是切平面）正好侧对着人时只剩一条线：换到离老师定的角度最近、看得出是个面的角度。 */
export function openAngle(model: SpaceModel): { az: number; el: number } {
  const { az, el, params } = model.home;
  const env = model.env(params);
  const { toWorld } = fitOf(model).world;
  const normals = model.items.flatMap((item) => {
    if (item.type !== "patch" || (item.when && !item.when(env))) return [];
    const [p, [a, b, c]] = [item.at(env), item.normal(env)];
    // 面内的两个方向先换到画图的坐标里再求法向量，压过 z 也不会错。
    const u = Math.hypot(a, b) > 1e-6 ? [-b, a, 0] : [1, 0, 0];
    const v = [b * u[2] - c * u[1], c * u[0] - a * u[2], a * u[1] - b * u[0]];
    const [o, q, r] = [p, p.map((x, k) => x + u[k]), p.map((x, k) => x + v[k])].map(toWorld);
    const [d, e] = [q, r].map((w) => w.map((x, k) => x - o[k]));
    const n = [d[1] * e[2] - d[2] * e[1], d[2] * e[0] - d[0] * e[2], d[0] * e[1] - d[1] * e[0]];
    const length = Math.hypot(...n);
    return length > 1e-9 ? [n.map((x) => x / length)] : [];
  });
  const open = (a: number, e: number) => {
    const { to } = cameraAt(a, e, [0, 0, 0], 1, 0, 0);
    return Math.min(...normals.map((n) => Math.abs(n[0] * to[0] + n[1] * to[1] + n[2] * to[2])));
  };
  if (!normals.length || open(az, el) >= 0.4) return { az, el };
  for (let turn = 5; turn <= 60; turn += 5) for (const a of [az + turn, az - turn]) if (open(a, el) >= 0.6) return { az: a, el };
  return { az, el };
}

function vertex(part: MeshPart, id: number): Vec {
  return [part.pos[id * 3], part.pos[id * 3 + 1], part.pos[id * 3 + 2]];
}

function cameraAt(az: number, el: number, mid: Vec, scale: number, cx: number, cy: number): Camera {
  const [c, s, ce, se] = [Math.cos(az * DEG), Math.sin(az * DEG), Math.cos(el * DEG), Math.sin(el * DEG)];
  return {
    to: [ce * c, ce * s, se],
    scale,
    P: (p) => {
      const [x, y, z] = [p[0] - mid[0], p[1] - mid[1], p[2] - mid[2]];
      return [cx + (-s * x + c * y) * scale, cy - (-se * c * x - se * s * y + ce * z) * scale, (ce * c * x + ce * s * y + se * z) * scale];
    },
  };
}

export function cameraOf(model: SpaceModel, state: FigureState, w: number, h: number): Camera {
  const fit = fitOf(model);
  const scale = Math.min((w / 2 - 14) / fit.halfW, (h / 2 - 9) / fit.halfH);
  return cameraAt(state.az, state.el, fit.mid, scale, w / 2, h / 2);
}

/** 数学坐标里的一点落在屏幕哪里。 */
export function projectPoint(model: SpaceModel, camera: Camera, p: Vec): [number, number, number] {
  return camera.P(fitOf(model).world.toWorld(p));
}

const meshes = new WeakMap<SpaceModel, { key: string; mesh: Mesh }>();
function meshOf(model: SpaceModel, state: FigureState): Mesh {
  const key = model.params.map((p) => state.params[p.name]).join();
  const known = meshes.get(model);
  if (known?.key === key) return known.mesh;
  const fit = fitOf(model);
  const mesh = buildMesh(model, state, fit.world, fit.reach);
  meshes.set(model, { key, mesh });
  return mesh;
}

/** 光滑曲面的轮廓线：法向正好和视线垂直的地方。 */
function outline(part: MeshPart, to: Vec): number[][] {
  const { pos, normal, tris } = part;
  const facing = (id: number) => normal[id * 3] * to[0] + normal[id * 3 + 1] * to[1] + normal[id * 3 + 2] * to[2];
  const out: number[][] = [];
  for (let t = 0; t < tris.length; t += 3) {
    const ids = [tris[t], tris[t + 1], tris[t + 2]];
    const f = ids.map(facing);
    if (f.every((v) => v > 0) || f.every((v) => v <= 0)) continue;
    const seg: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      const j = (i + 1) % 3;
      if (f[i] > 0 === f[j] > 0) continue;
      const k = f[i] / (f[i] - f[j]);
      for (let a = 0; a < 3; a += 1) seg.push(pos[ids[i] * 3 + a] + (pos[ids[j] * 3 + a] - pos[ids[i] * 3 + a]) * k);
    }
    if (seg.length === 6) out.push(seg);
  }
  return out;
}

const LIGHT = [0.35, -0.45, 0.82];

export function renderSpace(model: SpaceModel, state: FigureState, w: number, h: number, dragging: string | null = null, rails: Prim[] = [], stiff: ReadonlySet<string> = new Set()): Scene {
  const camera = cameraOf(model, state, w, h);
  const mesh = meshOf(model, state);
  const fit = fitOf(model);
  const k = textScale(w);
  const env: Env = model.env(state.params);
  const raster = new DepthRaster(w, h);
  const triangles: Triangle[] = [];
  for (const part of mesh.parts) {
    const count = part.pos.length / 3;
    const screen = new Float64Array(count * 3);
    for (let i = 0; i < count; i += 1) screen.set(camera.P(vertex(part, i)), i * 3);
    for (let t = 0; t < part.tris.length; t += 3) {
      const [a, b, c] = [part.tris[t] * 3, part.tris[t + 1] * 3, part.tris[t + 2] * 3];
      const lit = part.smooth ? Math.abs(part.normal[a] * LIGHT[0] + part.normal[a + 1] * LIGHT[1] + part.normal[a + 2] * LIGHT[2]) : 0.8;
      triangles.push({ p: [screen[a], screen[a + 1], screen[a + 2], screen[b], screen[b + 1], screen[b + 2], screen[c], screen[c + 1], screen[c + 2]], color: RGB[part.color], alpha: part.alpha, shade: 0.72 + 0.42 * lit });
    }
  }
  raster.draw(triangles);

  const back: Prim[] = [];
  const front: Prim[] = [];
  const labels = new LabelLayout(w, h);
  labels.covered = (x, y) => raster.covers(x, y);
  const bias = Math.max(2.2, fit.reach * camera.scale * 0.014);
  const wishes: Parameters<LabelLayout["add"]>[0][] = [];

  /** 一条线按有没有被挡住切成几截：挡住的进 back（虚线），露出来的进 front。 */
  const stroke = (pts: ArrayLike<number>, style: { color: string; hiddenColor?: string; width: number; dash?: number[]; hiddenDash?: number[]; arrow?: boolean; soft?: number }): number[] => {
    const flat: number[] = [];
    let run: number[] = [];
    let hiddenRun = false;
    const flush = () => {
      if (run.length >= 4) (hiddenRun ? back : front).push({ t: "line", pts: run, color: hiddenRun ? (style.hiddenColor ?? style.color) : style.color, width: style.width, ...(hiddenRun ? (style.hiddenDash ? { dash: style.hiddenDash } : {}) : style.dash ? { dash: style.dash } : {}) });
    };
    let last: [number, number, number] | null = null;
    for (let i = 0; i < pts.length; i += 3) {
      const p = camera.P([pts[i], pts[i + 1], pts[i + 2]]);
      const parts: number = last ? Math.max(1, Math.ceil(Math.hypot(p[0] - last[0], p[1] - last[1]) / 4)) : 1;
      for (let j = last ? 1 : parts; j <= parts; j += 1) {
        const f: number = j / parts;
        const q: [number, number, number] = last ? [last[0] + (p[0] - last[0]) * f, last[1] + (p[1] - last[1]) * f, last[2] + (p[2] - last[2]) * f] : p;
        const hidden = raster.hidden(q[0], q[1], q[2], bias * (style.soft ?? 1));
        if (hidden !== hiddenRun && run.length) {
          run.push(q[0], q[1]);
          flush();
          run = [];
        }
        hiddenRun = hidden;
        run.push(q[0], q[1]);
        flat.push(q[0], q[1]);
      }
      last = p;
    }
    flush();
    if (style.arrow && flat.length >= 4) front.push({ t: "fill", pts: arrowHead(flat, (5 + style.width * 1.6) * k), color: style.color });
    return flat;
  };

  fit.axes.forEach(([a, b], i) => {
    const pts: number[] = [];
    for (let j = 0; j <= 20; j += 1) pts.push(...a.map((v, n) => v + ((b[n] - v) * j) / 20));
    const flat = stroke(pts, { color: "#8d9298", hiddenColor: "#aeb2b7", width: 1.2 * k, hiddenDash: [4, 4], arrow: true });
    const n = flat.length;
    const [ex, ey] = [flat[n - 2], flat[n - 1]];
    const [ox, oy] = [ex - flat[0], ey - flat[1]];
    const length = Math.hypot(ox, oy);
    // y 朝上时，竖直的那根是 y，朝里的那根是 z 的反方向。
    const name = model.up === "y" ? [0, 2, 1][i] : i;
    if (length > 14) labels.fixed(ex + (ox / length) * 9 * k, ey + (oy / length) * 9 * k, model.up === "y" && i === 1 ? "" : model.axisNames[name], 14 * k, "#767c83");
  });

  for (const part of mesh.parts) {
    if (!part.smooth) continue;
    for (const seg of outline(part, camera.to)) stroke(seg, { color: INK.blue === INK[part.color] ? "#3f6f97" : INK[part.color], hiddenColor: rgba(part.color, 0.28), width: 1.5 * k, soft: 1.6 });
  }
  const isLine = (item: Stroke) => item.color !== "grid" && item.color !== "rim";
  for (const item of mesh.strokes) {
    if (item.color === "grid") stroke(item.pts, { color: "rgba(63,111,151,.42)", hiddenColor: "rgba(63,111,151,.16)", width: 0.9 * k });
    else if (item.color === "rim") stroke(item.pts, { color: "#3f6f97", hiddenColor: "#8fa9bf", hiddenDash: [5, 4], width: item.width * k });
  }
  for (const item of mesh.strokes) {
    if (!isLine(item)) continue;
    const color = INK[item.color as keyof typeof INK];
    const flat = stroke(item.pts, { color, width: item.width * k, hiddenDash: item.width > 2.4 ? [7, 6] : [5, 5], ...(item.dash ? { dash: [6, 5] } : {}), arrow: item.arrow });
    labels.avoidLine(flat, 24);
    if (item.label) wishes.push({ spots: labelSpots([flat], w, h), text: item.label, size: 15 * k, color: TEXT_INK[item.color as keyof typeof INK] });
  }

  const dots: Prim[] = [];
  const center = camera.P(fit.mid);
  type Named = { x: number; y: number; z: number; text: string; color: string; gap: number };
  const named: Named[] = [];
  for (const { item, at, spots } of mesh.anchors) {
    if (item.when && !item.when(env)) continue;
    const [x, y, z] = camera.P(at);
    if (item.type === "text") {
      wishes.push({ spots: (spots ?? [at]).map((p) => camera.P(p)).map(([px, py]) => [px, py]), text: item.text, size: 15 * k, color: TEXT_INK[item.color] });
      continue;
    }
    labels.dots.push([x, y]);
    if (item.drag) dots.push({ t: "knob", x, y, off: stiff.has(item.drag.join()), on: dragging === item.drag.join() });
    else dots.push({ t: "dot", x, y, r: 3 * k, color: INK[item.color] });
    if (item.label) named.push({ x, y, z, text: item.label, color: TEXT_INK[item.color], gap: item.drag ? 7 : 0 });
  }
  // 转到两个点重合时，写成 B(C)，近的在前。
  const used = new Set<Named>();
  for (const point of [...named].sort((a, b) => b.z - a.z)) {
    if (used.has(point)) continue;
    const same = named.filter((other) => !used.has(other) && Math.hypot(other.x - point.x, other.y - point.y) < 9 * k && other !== point);
    for (const other of [point, ...same]) used.add(other);
    labels.add({ spots: [[point.x, point.y]], text: joinNames([point, ...same].map((s) => s.text)), size: 16 * k, color: point.color, gap: Math.max(point.gap, ...same.map((s) => s.gap)), away: [center[0], center[1]] });
  }
  // 能挪的地方少的先摆，曲线的名字有好几处可挑，让着它们。
  for (const wish of wishes.sort((a, b) => a.spots.length - b.spots.length)) labels.add({ ...wish, outside: true });
  const paint: Prim[] = mesh.parts.length ? [{ t: "raster", data: raster.image(), w: raster.w, h: raster.h }] : [];
  return { prims: [...rails, ...back, ...paint, ...front, ...dots, ...labels.prims.filter((p) => p.t !== "label" || p.text)], drawn: mesh.drawn };
}

/** 重合的点：字母写成 B(C)，长一点的名字并排写。 */
function joinNames(names: string[]): string {
  if (names.length < 2) return names[0];
  return names.every((name) => name.length <= 3) ? `${asPointName(names[0])}(${names.slice(1).map(asPointName).join(",")})` : names.join(" ");
}

/** `A1` 单独写时下标会自动缩小，合在一起写时要写明。 */
function asPointName(text: string): string {
  return /^[A-Z]\d$/.test(text) ? `${text[0]}_${text[1]}` : text;
}

/** 立体图转到离谱的角度没有意义：上下最多到 85°。 */
export const clampEl = (el: number) => clamp(el, -85, 85);
