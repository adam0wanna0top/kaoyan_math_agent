/** 一张“活的图”编译好以后的样子。几何都是函数：给一组参数，算出此刻的位置。 */
import type { Env, Fn } from "./expr";

export type ColorName = "green" | "blue" | "pink" | "olive" | "gray" | "black";
export type Vec = number[];
export type VecFn = (env: Env) => Vec;

export type SnapSpot = { at: number; label: string };
export type Param = {
  name: string;
  /** 滑条左边显示的名字。 */
  label: string;
  home: number;
  min: number;
  max: number;
  snaps: SnapSpot[];
  /** 不想出滑条、只在图上拖时为 false。 */
  slider: boolean;
};

/** 一个点沿一两个参数走：拖它就是改这一两个参数。 */
export type Drag = string[];

export type Look = {
  color: ColorName;
  width?: number;
  dash?: boolean;
  /** 填色的深浅，0–1。 */
  opacity?: number;
  label?: string;
  when?: Fn;
};

export type Range = [Fn, Fn];

export type PlaneItem = Look &
  (
    | { type: "graph"; f: Fn; of: "x" | "y"; range?: Range; drag?: Drag }
    | { type: "param"; x: Fn; y: Fn; variable: string; range: Range; drag?: Drag; closed?: boolean }
    | { type: "line"; at: VecFn; dir: VecFn; drag?: Drag }
    | { type: "segment"; from: VecFn; to: VecFn; arrow: boolean; drag?: Drag }
    | { type: "between"; along: "x" | "y"; range: Range; low: Fn; high: Fn }
    | { type: "polar"; theta: Range; low: Fn; high: Fn }
    | { type: "polygon"; points: VecFn[]; edges: boolean }
    | { type: "point"; at: VecFn; drag?: Drag; hollow?: boolean; auto?: boolean }
    | { type: "text"; at: VecFn; text: string }
  );

/** 曲面的一片：u、v 都从 0 到 1，算出空间里的点。 */
export type Patch = { at: (env: Env, u: number, v: number) => Vec; nu: number; nv: number; gridU: number; gridV: number };

export type SpaceItem = Look &
  (
    | { type: "surface"; patches: Patch[]; grid: boolean; clip: boolean }
    | { type: "faces"; faces: VecFn[][]; edges: boolean }
    /** touch：写明了是哪个曲面的切平面。 */
    | { type: "patch"; at: VecFn; normal: VecFn; size: Fn; touch?: boolean }
    | { type: "path"; at: (env: Env, t: number) => Vec; steps: number; arrow?: boolean; straight?: boolean }
    | { type: "line"; at: VecFn; dir: VecFn }
    /** auto：老师没放、应用补上的切点。 */
    | { type: "point"; at: VecFn; drag?: Drag; auto?: boolean }
    | { type: "text"; at: VecFn; text: string }
  );

export type Readout = { parts: TextPart[]; otherwise?: TextPart[]; when?: Fn; color?: ColorName };
export type TextPart = { text: string } | { value: Fn; param?: string; digits: number } | { write: (env: Env) => string };

export type FigureState = { params: Record<string, number>; az: number; el: number };
export type Spot = { label: string; params: Record<string, number>; az?: number; el?: number };

type Common = {
  title: string;
  /** 老师在改正上一张画错的图。 */
  redraw: boolean;
  params: Param[];
  readouts: Readout[];
  spots: Spot[];
  home: FigureState;
  axes: boolean;
  /** 坐标轴的名字。 */
  axisNames: string[];
  /** 给一组参数，算出算式要用的全部名字的值。 */
  env: (params: Record<string, number>) => Env;
  /** 读不懂、跳过了的部分，写进日志。 */
  skipped: string[];
};
export type PlaneModel = Common & { kind: "plane"; items: PlaneItem[]; view: { x: [number, number]; y: [number, number] }; equal: boolean };
export type SpaceModel = Common & { kind: "space"; items: SpaceItem[]; up: "z" | "y"; zRange?: [number, number]; zScale?: number };
export type FigureModel = PlaneModel | SpaceModel;
