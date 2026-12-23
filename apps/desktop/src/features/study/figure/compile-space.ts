/** 立体图里每一样东西怎么读。曲面都化成一片片 u、v 从 0 到 1 的参数曲面。 */
import { asList, asText, type Compiler, type Dict } from "./compiler";
import { derivative, type Env, ExprError, type Fn } from "./expr";
import { plainMath } from "./format";
import type { Loose } from "./loose-json";
import { curveVariable, endpoints, lineThrough } from "./compile-plane";
import type { Patch, Range, SpaceItem, Vec, VecFn } from "./types";

const TAU: Range = [() => 0, () => Math.PI * 2];

/** 临时放进几个变量再求值。曲面取点很密，这里直接写入再删掉。 */
function at3(env: Env, names: readonly string[], values: readonly number[], fns: readonly Fn[]): Vec {
  const old = names.map((name) => env[name]);
  names.forEach((name, i) => {
    env[name] = values[i];
  });
  const out = fns.map((fn) => fn(env));
  names.forEach((name, i) => {
    if (old[i] === undefined) delete env[name];
    else env[name] = old[i];
  });
  return out;
}
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

function compileSurface(c: Compiler, item: Dict): Patch[] {
  const uv = (["u", "v"] as const).every((name) => Array.isArray(item[name]));
  if (uv) {
    const [u, v] = [c.range(item.u), c.range(item.v)];
    const names = ["u", "v"];
    const fns = [c.expr(item.x, names), c.expr(item.y, names), c.expr(item.z, names)];
    return [{ nu: 40, nv: 40, gridU: 8, gridV: 8, at: (env, s, t) => at3(env, names, [mix(u[0](env), u[1](env), s), mix(v[0](env), v[1](env), t)], fns) }];
  }
  // 哪个坐标写成算式，它就是另外两个的函数；没写明时当成 z。
  const axes = ["x", "y", "z"];
  const out = axes.find((name) => c.has(item[name]) && !(name !== "z" && c.has(item.z))) ?? "z";
  const source = c.has(item[out]) ? item[out] : (item.expr ?? item.f ?? item.formula);
  const [p, q] = axes.filter((name) => name !== out);
  const place = (a: number, b: number, value: number): Vec => {
    const point: Record<string, number> = { [p]: a, [q]: b, [out]: value };
    return [point.x, point.y, point.z];
  };
  if (item.r !== undefined || item.theta !== undefined) {
    const names = [p, q, "r", "theta"];
    const f = [c.expr(source, names)];
    const theta = item.theta === undefined ? TAU : c.range(item.theta);
    const r: Range = Array.isArray(item.r) ? c.range(item.r, ["theta"]) : [() => 0, c.expr(item.r ?? 1, ["theta"])];
    return [{
      nu: 24, nv: 72, gridU: 4, gridV: 12,
      at: (env, s, t) => {
        const angle = mix(theta[0](env), theta[1](env), t);
        const [low, high] = at3(env, ["theta"], [angle], r);
        const radius = mix(low, high, s);
        const a = radius * Math.cos(angle);
        const b = radius * Math.sin(angle);
        return place(a, b, at3(env, names, [a, b, radius, angle], f)[0]);
      },
    }];
  }
  const f = [c.expr(source, [p, q])];
  const fallback = ["-2", "2"];
  const rangeP = item[p] ?? fallback;
  const rangeQ = item[q] ?? fallback;
  // 其中一个范围可以依赖另一个，例如 y: ["x^2", "1"]。
  const dependsOnP = Array.isArray(rangeQ) && rangeQ.some((v) => new RegExp(`(^|[^A-Za-z])${p}`).test(asText(v) ?? ""));
  const [first, second, firstRange, secondRange] = dependsOnP || !Array.isArray(rangeP) ? [p, q, c.range(rangeP), c.range(rangeQ, [p])] : [q, p, c.range(rangeQ), c.range(rangeP, [q])];
  return [{
    nu: 40, nv: 40, gridU: 8, gridV: 8,
    at: (env, s, t) => {
      const a = mix(firstRange[0](env), firstRange[1](env), s);
      const [low, high] = at3(env, [first], [a], secondRange);
      const b = mix(low, high, t);
      const value = at3(env, [first, second], [a, b], f)[0];
      return first === p ? place(a, b, value) : place(b, a, value);
    },
  }];
}

/** 面可以写成 ["A","B","C"]、"A,B,C" 或 "ABB1A1"。 */
function vertexNames(face: Loose): Loose[] {
  if (typeof face !== "string") return asList(face);
  return /[,，\s]/.test(face.trim()) ? face.trim().split(/[,，\s]+/) : (face.match(/[A-Za-z]_?\d*'?/g) ?? []);
}

/** 平面图形绕轴转出来的立体：四条边各扫出一个面，没转满一圈时再加两个截面。 */
function compileRevolve(c: Compiler, item: Dict): { patches: Patch[]; profile: (env: Env, t: number) => Vec } {
  const axis = (asText(item.axis) ?? "x").toLowerCase().includes("y") ? "y" : "x";
  const x = c.range(Array.isArray(item.x) ? item.x : (item.range ?? item.domain));
  const high = c.expr(item.upper ?? item.y ?? item.f ?? item.expr, ["x"]);
  const low = c.has(item.lower) ? c.expr(item.lower, ["x"]) : () => 0;
  const angle: Range = Array.isArray(item.angle) ? c.range(item.angle) : [() => 0, item.angle === undefined ? () => Math.PI * 2 : c.expr(item.angle)];
  // 沿边界走一圈的四段：上边、右边、下边、左边。
  const side = (env: Env, which: number, t: number): [number, number] => {
    const [a, b] = [x[0](env), x[1](env)];
    const px = which === 0 ? mix(a, b, t) : which === 1 ? b : which === 2 ? mix(b, a, t) : a;
    const [top, bottom] = at3(env, ["x"], [px], [high, low]);
    return [px, which === 0 ? top : which === 2 ? bottom : which === 1 ? mix(top, bottom, t) : mix(bottom, top, t)];
  };
  const turn = ([px, py]: [number, number], a: number): Vec => axis === "x" ? [px, py * Math.cos(a), py * Math.sin(a)] : [px * Math.cos(a), py, px * Math.sin(a)];
  const at = (env: Env, t: number) => mix(angle[0](env), angle[1](env), t);
  const swept = [0, 1, 2, 3].map((which): Patch => ({
    nu: which % 2 ? 6 : 32, nv: 64, gridU: which % 2 ? 1 : 4, gridV: 12,
    at: (env, s, t) => turn(side(env, which, s), at(env, t)),
  }));
  const section = (end: 0 | 1): Patch => ({
    nu: 32, nv: 8, gridU: 1, gridV: 1,
    at: (env, s, t) => {
      const full = Math.abs(angle[1](env) - angle[0](env)) >= Math.PI * 2 - 1e-3;
      if (full) return [Number.NaN, Number.NaN, Number.NaN];
      const px = mix(x[0](env), x[1](env), s);
      const [top, bottom] = at3(env, ["x"], [px], [high, low]);
      return turn([px, mix(bottom, top, t)], at(env, end));
    },
  });
  return { patches: [...swept, section(0), section(1)], profile: (env, s) => turn(side(env, 0, s), at(env, 1)) };
}

export function compileSpaceItem(c: Compiler, item: Dict): SpaceItem[] {
  const type = (asText(item.type) ?? "").toLowerCase();
  const grid = item.grid !== false && item.mesh !== false;
  switch (type) {
    case "surface":
      return [{ ...c.look(item, "blue"), type: "surface", patches: compileSurface(c, item), grid, clip: true }];
    case "region": {
      // 底面上的一块区域：高度是 0 的曲面。
      if (item.points !== undefined) return [{ ...c.look(item, "olive"), type: "faces", faces: [asList(item.points).map((p) => c.point(p))], edges: true }];
      const flat: Dict = { ...item, z: item.z ?? 0 };
      if (Array.isArray(item.x) && item.y === undefined) flat.y = [item.lower ?? 0, item.upper ?? 0];
      return [{ ...c.look(item, "olive"), type: "surface", patches: compileSurface(c, flat), grid: false, clip: false }];
    }
    case "sphere": {
      const center = c.point(item.center ?? item.at ?? [0, 0, 0]);
      const r = c.expr(item.r ?? item.radius);
      const at: Patch["at"] = (env, s, t) => {
        const [x, y, z] = center(env);
        const [radius, a, b] = [r(env), Math.PI * (s - 0.5), Math.PI * 2 * t];
        return [x + radius * Math.cos(a) * Math.cos(b), y + radius * Math.cos(a) * Math.sin(b), z + radius * Math.sin(a)];
      };
      return [{ ...c.look(item, "blue"), type: "surface", patches: [{ nu: 32, nv: 64, gridU: 6, gridV: 12, at }], grid, clip: false }];
    }
    case "cylinder": {
      const center = Array.isArray(item.center) ? item.center : [0, 0];
      const [cx, cy, r] = [c.expr(center[0]), c.expr(center[1]), c.expr(item.r ?? item.radius)];
      const z = c.range(item.z ?? [0, item.height ?? 1], ["x", "y"]);
      const at: Patch["at"] = (env, s, t) => {
        const a = Math.PI * 2 * t;
        const [x, y] = [cx(env) + r(env) * Math.cos(a), cy(env) + r(env) * Math.sin(a)];
        const [low, high] = at3(env, ["x", "y"], [x, y], z);
        return [x, y, mix(low, high, s)];
      };
      return [{ ...c.look(item, "blue"), type: "surface", patches: [{ nu: 12, nv: 64, gridU: 1, gridV: 12, at }], grid, clip: false }];
    }
    case "revolve":
    case "revolution": {
      const { patches, profile } = compileRevolve(c, item);
      const look = c.look(item, "blue");
      return [{ ...look, type: "surface", patches, grid, clip: false }, { color: "green", width: 2.6, type: "path", steps: 48, at: profile, ...(look.when ? { when: look.when } : {}) }];
    }
    case "polyhedron":
    case "solid":
      return [{ ...c.look(item, "blue"), type: "faces", edges: true, faces: asList(item.faces).map((face) => vertexNames(face).map((p) => c.point(p))) }];
    case "polygon":
    case "face":
      return [{ ...c.look(item, "blue"), type: "faces", edges: item.edges !== false, faces: [asList(item.points).map((p) => c.point(p))] }];
    case "plane": {
      if (item.points !== undefined) return [{ ...c.look(item, "green"), type: "faces", edges: true, faces: [asList(item.points).map((p) => c.point(p))] }];
      const look = c.look(item, "green");
      const size = item.size === undefined ? () => 0 : c.expr(item.size);
      if (c.has(item.of)) {
        // 曲面 z = of 在 (x, y) 处的切平面：高度和法向量由应用算。
        const f = c.graph(item.of, ["x", "y"]);
        const touch = c.point(item.at ?? item.point ?? item.through);
        const at: VecFn = (env) => {
          const [x, y] = touch(env);
          return [x, y, f({ ...env, x, y })];
        };
        const where = item.at ?? item.point ?? item.through;
        const drag = c.drag(item.drag) ?? c.drag(asList(where).slice(0, 2));
        return [{
          ...look, type: "patch", size, touch: true, at,
          normal: (env) => {
            const [x, y] = touch(env);
            return [derivative((v) => f({ ...env, x: v, y }), x), derivative((v) => f({ ...env, x, y: v }), y), -1];
          },
        }, ...(drag ? [{ color: look.color, type: "point" as const, at, drag, auto: true, ...(look.when ? { when: look.when } : {}) }] : [])];
      }
      if (c.has(item.z) || Array.isArray(item.z) || (item.normal === undefined && (c.has(item.x) || c.has(item.y)))) return [{ ...look, type: "surface", patches: compileSurface(c, item), grid: false, clip: true }];
      return [{ ...look, type: "patch", at: c.point(item.at ?? item.point ?? item.through ?? [0, 0, 0]), normal: c.point(item.normal), size }];
    }
    case "curve": {
      const { name, range } = curveVariable(c, item);
      const fns = [c.expr(item.x ?? 0, [name]), c.expr(item.y ?? 0, [name]), c.expr(item.z ?? 0, [name])];
      return [{ ...c.look(item, "pink"), type: "path", steps: 96, at: (env, t) => at3(env, [name], [mix(range[0](env), range[1](env), t)], fns) }];
    }
    case "circle": {
      const center = c.point(item.center ?? item.at ?? [0, 0, 0]);
      const r = c.expr(item.r ?? item.radius);
      return [{ ...c.look(item, "pink"), type: "path", steps: 96, at: (env, t) => {
        const [x, y, z] = center(env);
        return [x + r(env) * Math.cos(Math.PI * 2 * t), y + r(env) * Math.sin(Math.PI * 2 * t), z];
      } }];
    }
    case "segment":
    case "arrow":
    case "vector": {
      const [from, to] = endpoints(c, item);
      return [{ ...c.look(item, type === "segment" ? "green" : "pink", "gray"), type: "path", steps: 24, straight: true, arrow: type !== "segment", at: (env, t) => {
        const a = from(env);
        return to(env).map((v, i) => mix(a[i], v, t));
      } }];
    }
    case "line":
      return [{ ...c.look(item, "green", "gray"), type: "line", ...(lineThrough(c, item) as { at: VecFn; dir: VecFn }) }];
    case "point": {
      const drag = c.drag(item.drag);
      const written = c.point(item.at ?? item.point ?? [item.x ?? 0, item.y ?? 0, item.z ?? 0]);
      // 写了在哪个曲面上，高度就由应用算。
      const on = c.has(item.of) ? c.graph(item.of, ["x", "y"]) : null;
      const at: VecFn = on ? (env) => {
        const [x, y] = written(env);
        return [x, y, on({ ...env, x, y })];
      } : written;
      return [{ ...c.look(item, drag ? "green" : "black"), type: "point", at, drag }];
    }
    case "text":
    case "label":
      return [{ ...c.look(item, "black"), type: "text", at: c.point(item.at ?? [item.x ?? 0, item.y ?? 0, item.z ?? 0]), text: plainMath(asText(item.text) ?? asText(item.label) ?? "") }];
    default:
      throw new ExprError(`不认识“${type}”`);
  }
}
