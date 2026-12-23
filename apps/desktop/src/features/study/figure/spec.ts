/**
 * 把老师写的“图的说明”读成一张能画的图。
 *
 * 一样东西读不懂就跳过，其余照画；只有整张都画不出来才算失败，由对话退回文字讲。
 * 不核对图和题目对不对得上：用户定了图允许有误差，画错了由学生说“图不对”再重画。
 */
import { asList, asText, Compiler, type Dict, isDict } from "./compiler";
import { compilePlaneItem } from "./compile-plane";
import { compileSpaceItem } from "./compile-space";
import { type Env, ExprError, plainName, withinBudget } from "./expr";
import { checkSpots, followDrags } from "./follow";
import { plainMath, tidy } from "./format";
import { type Loose, LooseJsonError, parseLooseJson } from "./loose-json";
import { autoPlaneView, renderPlane } from "./plane";
import { clampEl, openAngle, renderSpace } from "./space";
import type { FigureModel, FigureState, Param, PlaneItem, PlaneModel, Readout, SnapSpot, SpaceItem, SpaceModel, Spot } from "./types";

export type ParsedFigure = { ok: true; model: FigureModel } | { ok: false; reason: string };

const MAX_ITEMS = 60;
const MAX_PARAMS = 8;

/** 特殊值怎么显示：短算式照写（√3、2π），数和长算式写成数。 */
function snapLabel(source: Loose | undefined, at: number): string {
  const written = asText(source) ?? "";
  if (typeof source === "string" && !/^[\d.\s-]+$/.test(written) && written.length <= 14 && !/\b(root|int|diff|if)\(/.test(written)) return plainMath(written);
  return tidy(at, 3).replace(/(\.\d*?)0+$/, "$1");
}

function readParams(c: Compiler, raw: Loose | undefined): Param[] {
  const list: Dict[] = isDict(raw) ? Object.entries(raw).map(([name, value]): Dict => (isDict(value) ? { name, ...value } : { name, value })) : asList(raw).filter(isDict);
  const params: Param[] = [];
  // 参数的范围和初值只用数和常数写；前面的参数可以用在后面的里。
  const env: Env = {};
  for (const item of list.slice(0, MAX_PARAMS)) {
    const written = asText(item.name) ?? asText(item.id) ?? "";
    const name = plainName(written);
    try {
      if (!/^[\p{L}][\p{L}\d]*$/u.test(name)) throw new ExprError("名字不对");
      const range = asList(item.range);
      const min = c.expr(item.min ?? range[0])(env);
      const max = c.expr(item.max ?? range[1])(env);
      if (!(max > min) || !Number.isFinite(max - min)) throw new ExprError("范围不对");
      const start = item.value ?? item.init ?? item.initial ?? item.default ?? item.start;
      const home = Math.min(max, Math.max(min, start === undefined ? (min + max) / 2 : c.expr(start)(env)));
      if (!Number.isFinite(home)) throw new ExprError("初始值不对");
      const snaps: SnapSpot[] = [];
      const snap = (value: Loose | undefined, label?: string) => {
        if (value === undefined) return;
        const at = c.expr(value)(env);
        if (!(at >= min - 1e-9 && at <= max + 1e-9) || snaps.some((s) => Math.abs(s.at - at) < 1e-9)) return;
        snaps.push({ at, label: label ? plainMath(label) : snapLabel(value, at) });
      };
      for (const spot of asList(item.snap ?? item.snaps)) {
        try {
          if (isDict(spot)) snap(spot.at ?? spot.value, asText(spot.label));
          else snap(spot);
        } catch (error) {
          c.skip(`${written} 的特殊值`, error);
        }
      }
      snap(start);
      params.push({ name, label: plainMath(asText(item.label) ?? written), home, min, max, snaps, slider: item.slider !== false });
      env[name] = home;
      c.vars.add(name);
      c.paramNames.add(name);
    } catch (error) {
      c.skip(`能调的量“${written}”`, error);
    }
  }
  return params;
}

function angles(raw: Dict, c: Compiler): { az?: number; el?: number } {
  const source = isDict(raw.view) ? raw.view : isDict(raw.camera) ? raw.camera : raw;
  const out: { az?: number; el?: number } = {};
  for (const key of ["az", "el"] as const) {
    if (!c.has(source[key])) continue;
    try {
      const value = c.expr(source[key])({});
      if (Number.isFinite(value)) out[key] = key === "el" ? clampEl(value) : value;
    } catch (error) {
      c.skip("角度", error);
    }
  }
  return out;
}

function readSpots(c: Compiler, raw: Loose | undefined, params: Param[], env: Env): Spot[] {
  const spots: Spot[] = [];
  for (const item of asList(raw).filter(isDict).slice(0, 5)) {
    const label = plainMath(asText(item.label) ?? asText(item.text) ?? "");
    const target = [item.set, item.params, item.to, item.values].find(isDict) ?? {};
    const values: Record<string, number> = {};
    for (const param of params) {
      const source = target[param.name] ?? target[Object.keys(target).find((key) => plainName(key) === param.name) ?? ""];
      if (source === undefined) continue;
      try {
        const value = Math.min(param.max, Math.max(param.min, c.expr(source)(env)));
        if (!Number.isFinite(value)) continue;
        values[param.name] = value;
        if (!param.snaps.some((s) => Math.abs(s.at - value) < 1e-9)) param.snaps.push({ at: value, label: snapLabel(source, value) });
      } catch (error) {
        c.skip(`按钮“${label}”`, error);
      }
    }
    // 视角也有写进 set 里的。
    const view = { ...angles(target, c), ...angles(item, c) };
    if (label && (Object.keys(values).length || view.az !== undefined || view.el !== undefined)) spots.push({ label, params: values, ...view });
  }
  return spots;
}

function readReadouts(c: Compiler, raw: Loose | undefined): Readout[] {
  const out: Readout[] = [];
  for (const item of asList(raw).slice(0, 6)) {
    try {
      const source = isDict(item) ? item : { text: item };
      const text = asText(source.text) ?? asText(source.label);
      if (!text) continue;
      const full = isDict(item) && c.has(item.value) ? `${text} {${asText(item.value)}}` : text;
      const color = c.color(source.color);
      const otherwise = asText(source.else ?? source.otherwise);
      out.push({ parts: c.text(full), ...(color ? { color } : {}), ...(c.has(source.when) ? { when: c.condition(source.when) } : {}), ...(otherwise ? { otherwise: c.text(otherwise) } : {}) });
    } catch (error) {
      c.skip("图下面的一行字", error);
    }
  }
  return out;
}

function numberRange(c: Compiler, raw: Loose | undefined, env: Env): [number, number] | undefined {
  if (raw === undefined) return undefined;
  try {
    const [lo, hi] = c.range(raw);
    const [a, b] = [lo(env), hi(env)];
    return b > a && Number.isFinite(b - a) ? [a, b] : undefined;
  } catch (error) {
    c.skip("画多大范围", error);
    return undefined;
  }
}

/**
 * 老师为了躲开断点，常把一条曲线切成左右两段，中间留出一个大缺口。应用自己会在断点处断开，
 * 所以算式和样子都一样的几段合回一整条；分段涂不同颜色的不动。
 */
function joinCurves(items: Dict[]): Dict[] {
  const styleOf = (item: Dict) =>
    asText(item.type) === "curve" && asText(item.y) && Array.isArray(item.x) && item.when === undefined ? JSON.stringify([asText(item.y), item.color ?? null, item.dash ?? null]) : null;
  const counts = new Map<string, number>();
  for (const item of items) {
    const style = styleOf(item);
    if (style) counts.set(style, (counts.get(style) ?? 0) + 1);
  }
  const done = new Set<string>();
  return items.flatMap((item) => {
    const style = styleOf(item);
    if (!style || (counts.get(style) ?? 0) < 2) return [item];
    if (done.has(style)) return [];
    done.add(style);
    const { x: _range, ...whole } = item;
    const label = items.find((other) => styleOf(other) === style && other.label)?.label;
    return [{ ...whole, ...(label ? { label } : {}) }];
  });
}

export function compileFigure(raw: Loose): FigureModel {
  if (!isDict(raw)) throw new LooseJsonError("图的说明不是一个对象");
  const items = joinCurves(asList(raw.items ?? raw.elements ?? raw.objects).filter(isDict).slice(0, MAX_ITEMS));
  const kindText = asText(raw.kind) ?? asText(raw.type) ?? "";
  const solid = /space|3d|solid|立体/i.test(kindText) || (!/plane|2d|平面/i.test(kindText) && items.some((item) => /surface|revolve|sphere|cylinder|polyhedron/.test(asText(item.type) ?? "")));
  const c = new Compiler(solid ? 3 : 2);
  const params = readParams(c, raw.params);
  c.define(raw.defs ?? raw.definitions ?? raw.functions, raw.points);
  const homeParams = Object.fromEntries(params.map((p) => [p.name, p.home]));
  const env = c.env(homeParams);
  const view = isDict(raw.view) ? raw.view : {};
  const compiled: (PlaneItem | SpaceItem)[] = [];
  for (const item of items) {
    try {
      if (solid) compiled.push(...compileSpaceItem(c, item));
      else compiled.push(compilePlaneItem(c, item));
    } catch (error) {
      c.skip(`${asText(item.type) ?? "?"}${asText(item.label) ? `“${asText(item.label)}”` : ""}`, error);
    }
  }
  const followed = followDrags(c, items, compiled, readReadouts(c, raw.readouts ?? raw.readout ?? raw.values), params, homeParams);
  const names = asList(raw.axisNames).map((name) => plainMath(asText(name) ?? ""));
  const common = {
    title: plainMath(asText(raw.title) ?? asText(raw.name) ?? "图").slice(0, 40),
    redraw: raw.redraw === true,
    params,
    spots: checkSpots(c, followed.items, readSpots(c, raw.spots ?? raw.buttons, params, env), params, homeParams),
    readouts: followed.readouts,
    axisNames: names.length >= (solid ? 3 : 2) ? names : ["x", "y", "z"],
    env: (values: Record<string, number>) => c.env(values),
    skipped: c.skipped,
  };
  if (!solid) {
    const planeItems = followed.items as PlaneItem[];
    const auto = autoPlaneView(planeItems, env);
    const round = planeItems.some((item) => item.type === "param" || item.type === "polar");
    const model: PlaneModel = {
      ...common, kind: "plane", items: planeItems, home: { params: homeParams, az: 0, el: 0 },
      axes: raw.axes !== false,
      view: { x: numberRange(c, view.x, env) ?? auto.x, y: numberRange(c, view.y, env) ?? auto.y },
      equal: raw.equal === true || view.equal === true || round,
    };
    return model;
  }
  const spaceItems = followed.items as SpaceItem[];
  const turned = items.some((item) => /^revol/.test(asText(item.type) ?? ""));
  const up = asText(view.up) === "y" || (turned && asText(view.up) !== "z") ? "y" : "z";
  const angle = angles({ view }, c);
  const home: FigureState = { params: homeParams, az: angle.az ?? (up === "y" ? -68 : 32), el: angle.el ?? 20 };
  const faces = spaceItems.some((item) => item.type === "faces") && !spaceItems.some((item) => item.type === "surface");
  const zScale = typeof view.zscale === "number" && view.zscale > 0 ? view.zscale : undefined;
  const zRange = numberRange(c, view.z, env);
  const model: SpaceModel = { ...common, kind: "space", items: spaceItems, home, up, axes: typeof raw.axes === "boolean" ? raw.axes : !faces, ...(zRange ? { zRange } : {}), ...(zScale ? { zScale } : {}) };
  Object.assign(home, openAngle(model));
  return model;
}

const cache = new Map<string, ParsedFigure>();

/** 读一段图的说明。同一段文字只算一次。 */
export function parseFigure(source: string): ParsedFigure {
  const known = cache.get(source);
  if (known) return known;
  let result: ParsedFigure;
  try {
    const { result: drawn, tooHeavy } = withinBudget(() => {
      const model = compileFigure(parseLooseJson(source));
      return { model, scene: model.kind === "plane" ? renderPlane(model, model.home, 460, 236) : renderSpace(model, model.home, 230, 118) };
    });
    const { model, scene } = drawn;
    if (tooHeavy) result = { ok: false, reason: "算式里积分或求根套了太多层，算不过来" };
    else result = scene.drawn > 0 ? { ok: true, model } : { ok: false, reason: model.skipped[0] ?? "里面没有能画的东西" };
    if (model.skipped.length) console.warn("[study] 图里有几样没读懂，已跳过", model.skipped);
  } catch (error) {
    result = { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
  if (cache.size > 300) cache.clear();
  cache.set(source, result);
  return result;
}
