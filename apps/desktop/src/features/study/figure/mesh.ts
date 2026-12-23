/** 立体图的几何：把每样东西在当前参数下算成顶点、网格线和边线。只跟参数有关，转图时不用重算。 */
import type { Env } from "./expr";
import type { ColorName, FigureState, Patch, SpaceItem, SpaceModel, Vec } from "./types";

export type MeshPart = {
  color: ColorName;
  alpha: number;
  /** 顶点（世界坐标）和顶点法向，按 (nu+1)×(nv+1) 排。 */
  nu: number;
  nv: number;
  pos: Float64Array;
  normal: Float64Array;
  /** 三角形顶点编号；裁掉的不在里面。 */
  tris: number[];
  /** 平的面不画轮廓线。 */
  smooth: boolean;
};
export type Stroke = { pts: Float64Array; color: ColorName | "grid" | "rim"; width: number; dash: boolean; arrow?: boolean; label?: string; item?: SpaceItem };
export type Anchor = { item: Extract<SpaceItem, { type: "point" | "text" }>; at: Vec; /** 名字能摆的几处，按先后试。 */ spots?: Vec[] };
export type Bounds = { lo: Vec; hi: Vec };
export type World = { toWorld: (p: Vec) => Vec; scaleZ: number };
export type Mesh = { parts: MeshPart[]; strokes: Stroke[]; anchors: Anchor[]; drawn: number };

const ok = (p: Vec) => Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]);

/** 数学坐标换成画图用的坐标：默认 z 朝上；旋转体默认 y 朝上。z 太长或太扁时压一压。 */
export function worldOf(model: SpaceModel, scaleZ: number): World {
  if (model.up === "y") return { scaleZ, toWorld: ([x, y, z]) => [x, -z, y * scaleZ] };
  return { scaleZ, toWorld: ([x, y, z]) => [x, y, z * scaleZ] };
}

function patchMesh(patch: Patch, env: Env, world: World, z: [number, number] | undefined, look: { color: ColorName; alpha: number }, grid: boolean): { part: MeshPart; strokes: Stroke[] } | null {
  const { nu, nv } = patch;
  const cols = nv + 1;
  const pos = new Float64Array((nu + 1) * cols * 3);
  let any = false;
  for (let i = 0; i <= nu; i += 1) {
    for (let j = 0; j <= nv; j += 1) {
      const p = patch.at(env, i / nu, j / nv);
      const at = (i * cols + j) * 3;
      // 超出 z 范围的顶点拉回边界；整格都在外面的不画。
      const good = ok(p) && Math.abs(p[0]) < 1e4 && Math.abs(p[1]) < 1e4 && Math.abs(p[2]) < 1e4;
      const v = good ? world.toWorld(p) : [Number.NaN, Number.NaN, Number.NaN];
      pos.set(v, at);
      any ||= good;
    }
  }
  if (!any) return null;
  const tris: number[] = [];
  const zs = world.scaleZ;
  const [zlo, zhi] = z ? [z[0] * zs, z[1] * zs] : [Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY];
  const extra: number[] = [];
  const cut: Stroke[] = [];
  const get = (id: number): Vec => id * 3 < pos.length ? [pos[id * 3], pos[id * 3 + 1], pos[id * 3 + 2]] : extra.slice(id * 3 - pos.length, id * 3 - pos.length + 3);
  const emit = (a: number, b: number, c: number) => {
    const ids = [a, b, c];
    const vs = ids.map(get);
    if (!vs.every(ok)) return;
    if (vs.every((v) => v[2] >= zlo - 1e-9 && v[2] <= zhi + 1e-9)) {
      const [p, q, r] = vs;
      const cx = (q[1] - p[1]) * (r[2] - p[2]) - (q[2] - p[2]) * (r[1] - p[1]);
      const cy = (q[2] - p[2]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[2] - p[2]);
      const cz = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
      if (Math.hypot(cx, cy, cz) > 1e-12) tris.push(a, b, c);
      return;
    }
    // 跨过边界的三角形切掉外面的部分，切口就是一条整齐的边。
    let poly: Vec[] = vs;
    for (const [limit, sign] of [[zlo, 1], [zhi, -1]] as const) {
      if (!Number.isFinite(limit)) continue;
      const next: Vec[] = [];
      const edge: Vec[] = [];
      poly.forEach((p, i) => {
        const q = poly[(i + 1) % poly.length];
        const [dp, dq] = [(p[2] - limit) * sign, (q[2] - limit) * sign];
        if (dp >= 0) next.push(p);
        if (dp >= 0 !== dq >= 0) {
          const t = dp / (dp - dq);
          const m = p.map((v, k) => v + (q[k] - v) * t);
          next.push(m);
          edge.push(m);
        }
      });
      if (edge.length === 2) cut.push({ pts: Float64Array.from(edge.flat()), color: "rim", width: 1.5, dash: false });
      poly = next;
      if (poly.length < 3) return;
    }
    const first = pos.length / 3 + extra.length / 3;
    for (const p of poly) extra.push(...p);
    for (let i = 1; i + 1 < poly.length; i += 1) tris.push(first, first + i, first + i + 1);
  };
  for (let i = 0; i < nu; i += 1) {
    for (let j = 0; j < nv; j += 1) {
      const a = i * cols + j;
      emit(a, a + cols, a + cols + 1);
      emit(a, a + cols + 1, a + 1);
    }
  }
  if (!tris.length) return null;
  const all = Float64Array.from([...pos, ...extra]);
  const part: MeshPart = { ...look, nu, nv, pos: all, normal: vertexNormals(all, tris), tris, smooth: true };
  const strokes = [...cut, ...gridLines(patch, pos, cols, zlo, zhi, grid)];
  return { part, strokes };
}

function vertexNormals(pos: Float64Array, tris: number[]): Float64Array {
  const normal = new Float64Array(pos.length);
  for (let t = 0; t < tris.length; t += 3) {
    const [a, b, c] = [tris[t] * 3, tris[t + 1] * 3, tris[t + 2] * 3];
    const [ux, uy, uz] = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]];
    const [vx, vy, vz] = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (const at of [a, b, c]) for (let k = 0; k < 3; k += 1) normal[at + k] += n[k];
  }
  for (let i = 0; i < normal.length; i += 3) {
    const length = Math.hypot(normal[i], normal[i + 1], normal[i + 2]) || 1;
    for (let k = 0; k < 3; k += 1) normal[i + k] /= length;
  }
  return normal;
}

/** 网格线和四条边。首尾接上的边（整圈的曲面）和缩成一点的边不画。 */
function gridLines(patch: Patch, pos: Float64Array, cols: number, zlo: number, zhi: number, grid: boolean): Stroke[] {
  const { nu, nv, gridU, gridV } = patch;
  const out: Stroke[] = [];
  const line = (ids: number[], color: Stroke["color"], width: number) => {
    let run: number[] = [];
    const flush = () => {
      if (run.length >= 6) {
        let length = 0;
        for (let i = 3; i < run.length; i += 3) length += Math.hypot(run[i] - run[i - 3], run[i + 1] - run[i - 2], run[i + 2] - run[i - 1]);
        if (length > 1e-6) out.push({ pts: Float64Array.from(run), color, width, dash: false });
      }
      run = [];
    };
    for (const id of ids) {
      const v = [pos[id * 3], pos[id * 3 + 1], pos[id * 3 + 2]];
      if (ok(v) && v[2] >= zlo - 1e-9 && v[2] <= zhi + 1e-9) run.push(...v);
      else flush();
    }
    flush();
  };
  const row = (i: number) => Array.from({ length: nv + 1 }, (_, j) => i * cols + j);
  const col = (j: number) => Array.from({ length: nu + 1 }, (_, i) => i * cols + j);
  const same = (a: number[], b: number[]) => a.every((id, k) => Math.hypot(pos[id * 3] - pos[b[k] * 3], pos[id * 3 + 1] - pos[b[k] * 3 + 1], pos[id * 3 + 2] - pos[b[k] * 3 + 2]) < 1e-6);
  const closedU = same(row(0), row(nu));
  const closedV = same(col(0), col(nv));
  if (grid) {
    for (let k = closedU ? 0 : 1; k < gridU; k += 1) line(row(Math.round((nu * k) / gridU)), "grid", 1);
    for (let k = closedV ? 0 : 1; k < gridV; k += 1) line(col(Math.round((nv * k) / gridV)), "grid", 1);
  }
  if (!closedU) for (const i of [0, nu]) line(row(i), "rim", 1.6);
  if (!closedV) for (const j of [0, nv]) line(col(j), "rim", 1.6);
  return out;
}

function facesMesh(faces: Vec[][], look: { color: ColorName; alpha: number }): MeshPart | null {
  const pos: number[] = [];
  const tris: number[] = [];
  for (const face of faces) {
    if (face.length < 3 || !face.every(ok)) continue;
    const first = pos.length / 3;
    for (const p of face) pos.push(...p);
    for (let i = 1; i + 1 < face.length; i += 1) tris.push(first, first + i, first + i + 1);
  }
  if (!tris.length) return null;
  const all = Float64Array.from(pos);
  return { ...look, nu: 0, nv: 0, pos: all, normal: vertexNormals(all, tris), tris, smooth: false };
}

export function buildMesh(model: SpaceModel, state: FigureState, world: World, reach: number): Mesh {
  const env = model.env(state.params);
  const mesh: Mesh = { parts: [], strokes: [], anchors: [], drawn: 0 };
  const W = world.toWorld;
  const several = model.items.filter((item) => item.type === "surface").length > 1;
  for (const item of model.items) {
    if (item.when && !item.when(env)) continue;
    if (item.type === "surface") {
      const look = { color: item.color, alpha: item.opacity ?? (several ? 0.2 : 0.24) };
      const before = mesh.parts.length;
      for (const patch of item.patches) {
        const made = patchMesh(patch, env, world, item.clip ? model.zRange : undefined, look, item.grid);
        if (!made) continue;
        mesh.parts.push(made.part);
        mesh.strokes.push(...made.strokes);
      }
      if (mesh.parts.length > before) mesh.drawn += 1;
      if (item.label && mesh.parts.length > before) {
        const { pos } = mesh.parts[before];
        const spots = [0.2, 0.95, 0.72, 0.5, 0.35].map((f) => Math.floor((pos.length / 3 - 1) * f) * 3).map((i) => [pos[i], pos[i + 1], pos[i + 2]]).filter(ok);
        if (spots.length) mesh.anchors.push({ item: { ...item, type: "text", at: () => [], text: item.label }, at: spots[0], spots });
      }
    } else if (item.type === "faces") {
      const faces = item.faces.map((face) => face.map((p) => p(env)).map(W));
      const part = facesMesh(faces, { color: item.color, alpha: item.opacity ?? 0.12 });
      if (!part) continue;
      mesh.parts.push(part);
      mesh.drawn += 1;
      if (item.edges) {
        const seen = new Set<string>();
        const key = (p: Vec) => p.map((v) => v.toFixed(4)).join();
        for (const face of faces) {
          face.forEach((p, i) => {
            const q = face[(i + 1) % face.length];
            const id = [key(p), key(q)].sort().join("|");
            if (seen.has(id) || !ok(p) || !ok(q)) return;
            seen.add(id);
            mesh.strokes.push({ pts: Float64Array.from([...p, ...q]), color: item.color === "blue" ? "black" : item.color, width: item.width ?? 1.8, dash: !!item.dash });
          });
        }
      }
    } else if (item.type === "patch") {
      const [p, n] = [item.at(env), item.normal(env)];
      const length = Math.hypot(...n);
      if (!ok(p) || !(length > 1e-9)) continue;
      const [nx, ny, nz] = n.map((v) => v / length);
      // 在面内找两个互相垂直的方向：先取水平的那个，板子才摆得正。
      const flat = Math.hypot(nx, ny);
      const u = flat > 1e-6 ? [-ny / flat, nx / flat, 0] : [1, 0, 0];
      const v = [ny * u[2] - nz * u[1], nz * u[0] - nx * u[2], nx * u[1] - ny * u[0]];
      const size = item.size(env) > 0 ? item.size(env) / 2 : reach * 0.42;
      const corners = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => W(p.map((c, k) => c + size * (a * u[k] + b * v[k]))));
      const part = facesMesh([corners], { color: item.color, alpha: item.opacity ?? 0.26 });
      if (!part) continue;
      mesh.parts.push(part);
      mesh.drawn += 1;
      mesh.strokes.push({ pts: Float64Array.from([...corners, corners[0]].flat()), color: item.color, width: item.width ?? 1.8, dash: !!item.dash, ...(item.label ? { label: item.label } : {}) });
    } else if (item.type === "path" || item.type === "line") {
      const pts: number[] = [];
      const runs: number[][] = [];
      const steps = item.type === "path" ? item.steps : 24;
      for (let i = 0; i <= steps; i += 1) {
        const t = i / steps;
        let p: Vec;
        if (item.type === "path") p = item.at(env, t);
        else {
          const [at, dir] = [item.at(env), item.dir(env)];
          const k = ((t - 0.5) * 1.4 * reach) / (Math.hypot(...dir) || Number.NaN);
          p = at.map((c, j) => c + dir[j] * k);
        }
        if (ok(p)) pts.push(...W(p));
        else if (pts.length) runs.push(pts.splice(0));
      }
      if (pts.length) runs.push(pts);
      const good = runs.filter((run) => run.length >= 6);
      if (!good.length) continue;
      mesh.drawn += 1;
      good.forEach((run, i) => {
        mesh.strokes.push({ pts: Float64Array.from(run), color: item.color, width: item.width ?? 2.6, dash: !!item.dash, ...(item.type === "path" && item.arrow ? { arrow: true } : {}), ...(item.label && i === 0 ? { label: item.label } : {}) });
      });
    } else {
      const p = item.at(env);
      if (!ok(p)) continue;
      mesh.drawn += 1;
      mesh.anchors.push({ item, at: W(p) });
    }
  }
  return mesh;
}
