/**
 * 一份讲义里所有图的状态：每张图动到了哪、哪张在放大、提问要不要带上图。
 * 图的状态放在这里而不是组件里，所以内嵌的图、放大的图和小图看到的是同一张。
 */
import type { StudyFigureState, StudyFigureStates } from "@pi-desktop/shared";
import { easierAngle, type Grab, type Size, stiffDrags } from "./drag";
import { isAt } from "./readouts";
import { clampEl } from "./space";
import type { FigureModel, FigureState, Spot } from "./types";

export type SaveFigure = (key: string, state: StudyFigureState | null) => void;

const SAVE_AFTER_MS = 400;
const smooth = (t: number) => (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t));
const calm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** 存下来的状态可能来自改过的图：缺的参数用老师画的值补，超出范围的拉回来。 */
function restore(model: FigureModel, saved: StudyFigureState): FigureState {
  const params = { ...model.home.params };
  for (const p of model.params) if (Number.isFinite(saved.params[p.name])) params[p.name] = Math.min(p.max, Math.max(p.min, saved.params[p.name]));
  return { params, az: saved.az, el: clampEl(saved.el) };
}

export class LiveFigure {
  readonly key: string;
  readonly model: FigureModel;
  state: FigureState;
  /** 学生动过、还没复位。 */
  touched = false;
  dragging: string | null = null;
  /** 拖到了曲面看得见的边缘。 */
  edge: Grab | null = null;
  version = 0;
  private readonly listeners = new Set<() => void>();
  private goal: FigureState | null = null;
  private frame = 0;
  private timer = 0;
  private readonly store: FigureStore;

  constructor(store: FigureStore, key: string, model: FigureModel, start: FigureState) {
    this.store = store;
    this.key = key;
    this.model = model;
    this.state = start;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  getVersion = (): number => this.version;
  private changed(): void {
    this.version += 1;
    for (const listener of this.listeners) listener();
  }

  get atHome(): boolean {
    return isAt(this.model, this.state, this.model.home);
  }

  /** 学生动手了：停下动画，记住动过，提问时带上这张图。 */
  touch(): void {
    this.stop();
    this.edge = null;
    this.touched = true;
    this.store.carry(this.key);
    this.save();
  }
  set(state: FigureState): void {
    this.state = state;
    this.changed();
  }
  setDragging(value: string | null): void {
    this.dragging = value;
    this.changed();
  }
  setEdge(grab: Grab | null): void {
    this.edge = grab;
    this.changed();
  }

  private stop(): void {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.goal = null;
  }
  /** 动画没放完就收起或退出：直接停到终点。 */
  settle(): void {
    const { goal } = this;
    this.stop();
    if (goal) this.set(goal);
  }

  go(target: { params?: Record<string, number>; az?: number; el?: number }, ms = 650): void {
    this.stop();
    const from = this.state;
    const goal: FigureState = { params: { ...from.params, ...target.params }, az: target.az ?? from.az, el: target.el ?? from.el };
    // 角度走近的那一边。
    const az = from.az + ((((goal.az - from.az) % 360) + 540) % 360) - 180;
    this.goal = goal;
    if (calm() || typeof requestAnimationFrame !== "function") return this.settle();
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / ms));
      if (t >= 1) return this.settle();
      const e = smooth(t);
      const params = Object.fromEntries(Object.entries(goal.params).map(([name, v]) => [name, from.params[name] + (v - from.params[name]) * e]));
      this.set({ params, az: from.az + (az - from.az) * e, el: from.el + (goal.el - from.el) * e });
      this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }

  goSpot(spot: Spot): void {
    this.touch();
    this.go({ params: spot.params, az: spot.az, el: spot.el }, 700);
  }
  reset(): void {
    this.go(this.model.home);
    this.edge = null;
    this.touched = false;
    this.store.carry(null, this.key);
    this.save();
  }

  /** “换个角度再拖”：图转到最近的好拖的角度，点的位置不变。 */
  ease(size: Size): void {
    if (this.model.kind !== "space") return;
    const [stiff] = stiffDrags(this.model, this.state, size).values();
    const target = stiff ?? (this.edge?.what === "item" ? this.edge : null);
    const angle = target && easierAngle(this.model, this.state, size, target.index, target.drag);
    if (!angle) return;
    this.touch();
    this.go(angle, 600);
  }

  save(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.flush(), SAVE_AFTER_MS);
  }
  /** 立刻存：动画还没放完时存终点。 */
  flush(): void {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.timer = 0;
    this.store.persist(this.key, this.touched ? (this.goal ?? this.state) : null);
  }
}

export class FigureStore {
  private readonly figures = new Map<string, LiveFigure>();
  private saved: StudyFigureStates = {};
  private readonly saveFigure: SaveFigure;
  /** 提问时要带上的图。 */
  carried: string | null = null;
  /** 放大盖住讲义的图。 */
  zoomed: string | null = null;
  version = 0;
  private readonly listeners = new Set<() => void>();

  constructor(saveFigure: SaveFigure) {
    this.saveFigure = saveFigure;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  getVersion = (): number => this.version;
  private changed(): void {
    this.version += 1;
    for (const listener of this.listeners) listener();
  }

  /** 读到上次停在哪。必须在画第一张图之前调用。 */
  load(saved: StudyFigureStates): void {
    this.saved = saved;
  }

  /**
   * 取一张图；第一次取时决定从哪开始：上次停的位置优先，其次接着上一张图的位置和角度变过去。
   */
  get(key: string, model: FigureModel, previous?: string): LiveFigure {
    const known = this.figures.get(key);
    if (known && known.model === model) return known;
    const saved = this.saved[key];
    const before = previous ? this.figures.get(previous) : undefined;
    let start = model.home;
    let follow = false;
    if (saved) start = restore(model, saved);
    else if (before && before.model.kind === model.kind) {
      const shared = model.params.filter((p) => {
        const v = before.state.params[p.name];
        return v !== undefined && v >= p.min && v <= p.max;
      });
      follow = model.kind === "space" || shared.length > 0;
      start = { params: { ...model.home.params, ...Object.fromEntries(shared.map((p) => [p.name, before.state.params[p.name]])) }, az: before.state.az, el: before.state.el };
    }
    const figure = new LiveFigure(this, key, model, start);
    figure.touched = !!saved;
    this.figures.set(key, figure);
    if (follow) figure.go(model.home, 900);
    return figure;
  }
  peek(key: string | null): LiveFigure | undefined {
    return key ? this.figures.get(key) : undefined;
  }

  carry(key: string | null, only?: string): void {
    if (only && this.carried !== only) return;
    if (this.carried === key) return;
    this.carried = key;
    this.changed();
  }
  zoom(key: string | null): void {
    if (this.zoomed === key) return;
    this.zoomed = key;
    this.changed();
  }

  persist(key: string, state: FigureState | null): void {
    if (state) this.saved[key] = state;
    else delete this.saved[key];
    this.saveFigure(key, state);
  }
  /** 退出讲义或应用切到后台：没存的马上存。 */
  flush(): void {
    for (const figure of this.figures.values()) figure.flush();
  }
}
