/** 编译一张图时共用的部分：名字、点、范围、颜色这些写法怎么读。 */
import { compileExpr, type Env, ExprError, type Fn, plainName, type UserFn } from "./expr";
import { plainMath } from "./format";
import type { Loose } from "./loose-json";
import type { ColorName, Drag, Look, Range, TextPart, VecFn } from "./types";

export type Dict = { [key: string]: Loose };
export const isDict = (value: Loose | undefined): value is Dict => typeof value === "object" && value !== null && !Array.isArray(value);
export const asText = (value: Loose | undefined): string | undefined =>
  typeof value === "string" ? value : typeof value === "number" ? String(value) : undefined;
export const asList = (value: Loose | undefined): Loose[] => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]);

const COLORS: Record<string, ColorName> = {
  green: "green", accent: "green", teal: "green", 绿: "green", 绿色: "green",
  blue: "blue", cyan: "blue", 蓝: "blue", 蓝色: "blue",
  pink: "pink", red: "pink", purple: "pink", magenta: "pink", 红: "pink", 红色: "pink", 紫色: "pink",
  olive: "olive", yellow: "olive", orange: "olive", brown: "olive", 黄色: "olive", 橙色: "olive",
  gray: "gray", grey: "gray", 灰: "gray", 灰色: "gray",
  black: "black", ink: "black", 黑: "black", 黑色: "black",
};

export class Compiler {
  readonly dims: 2 | 3;
  readonly vars = new Set<string>();
  readonly fns = new Map<string, UserFn>();
  readonly points = new Map<string, VecFn>();
  readonly constants: { name: string; fn: Fn }[] = [];
  readonly paramNames = new Set<string>();
  readonly skipped: string[] = [];

  constructor(dims: 2 | 3) {
    this.dims = dims;
  }

  skip(what: string, error: unknown): void {
    this.skipped.push(`${what}：${error instanceof Error ? error.message : String(error)}`);
  }

  /** 编译一个算式；`y = x^2` 这种带等号的只取右边。 */
  expr(value: Loose | undefined, extra: string[] = []): Fn {
    if (typeof value === "number") return () => value;
    const text = asText(value);
    if (text === undefined) throw new ExprError("少了算式");
    const equation = /^\s*[\p{L}][\p{L}\d_{}]*(?:\([^()]*\))?\s*=(?!=)\s*([^=<>]+)$/u.exec(text);
    const vars = extra.length ? new Set([...this.vars, ...extra]) : this.vars;
    return compileExpr(equation ? equation[1] : text, { vars, fns: this.fns });
  }

  /** 一条曲线或一个曲面：写算式，或者只写老师起的函数名 `f`。 */
  graph(value: Loose | undefined, vars: string[]): Fn {
    const name = plainName(asText(value) ?? "");
    return this.expr(this.fns.has(name) ? `${name}(${vars.join(",")})` : value, vars);
  }

  /** 条件：等号就是“等于”，不当成 `y = …` 来拆。 */
  condition(value: Loose | undefined): Fn {
    if (typeof value === "boolean") return () => (value ? 1 : 0);
    return compileExpr(asText(value) ?? "", { vars: this.vars, fns: this.fns });
  }

  has(value: Loose | undefined): boolean {
    return typeof value === "number" || (typeof value === "string" && value.trim() !== "");
  }

  range(value: Loose | undefined, extra: string[] = []): Range {
    if (typeof value === "string") {
      const parts = /^\s*[[(]?(.+?)(?:,|\.\.\.?|，)(.+?)[\])]?\s*$/.exec(value);
      if (parts) return [this.expr(parts[1], extra), this.expr(parts[2], extra)];
    }
    if (!Array.isArray(value) || value.length < 2) throw new ExprError("范围要写成 [从, 到]");
    return [this.expr(value[0], extra), this.expr(value[1], extra)];
  }

  point(value: Loose | undefined): VecFn {
    if (typeof value === "string") {
      const named = this.points.get(plainName(value));
      if (named) return named;
      const inner = /^\s*[\p{L}\d_']*\s*[（(](.*)[)）]\s*$/u.exec(value);
      if (inner) return this.point(splitTop(inner[1]));
      throw new ExprError(`不认识点“${value}”`);
    }
    if (isDict(value)) return this.point(value.at ?? [value.x ?? 0, value.y ?? 0, value.z ?? 0]);
    if (!Array.isArray(value) || value.length < 2) throw new ExprError("点要写成 [x, y] 或点的名字");
    const parts = value.slice(0, this.dims).map((part) => this.expr(part));
    const [x, y, z] = parts;
    if (this.dims === 2) return (env) => [x(env), y(env)];
    return (env) => [x(env), y(env), z ? z(env) : 0];
  }

  drag(value: Loose | undefined): Drag | undefined {
    const names = asList(value).flatMap((item) => (typeof item === "string" ? item.split(/[,，\s]+/) : [])).map(plainName).filter((name) => this.paramNames.has(name));
    return names.length ? names.slice(0, 2) : undefined;
  }

  /** `aid` 是画成虚线时的默认颜色：虚的直线、线段多半是辅助线。 */
  look(item: Dict, fallback: ColorName, aid: ColorName = fallback): Look {
    const color = asText(item.color)?.trim().toLowerCase();
    const label = asText(item.label);
    const width = typeof item.width === "number" ? Math.min(8, Math.max(0.5, item.width)) : undefined;
    const opacity = typeof item.opacity === "number" ? Math.min(1, Math.max(0, item.opacity)) : undefined;
    const dash = item.dash === true || item.dashed === true || /dash|dot|虚/.test(asText(item.style) ?? "");
    return {
      color: (color && COLORS[color]) || (dash ? aid : fallback),
      ...(width ? { width } : {}),
      ...(opacity !== undefined ? { opacity } : {}),
      ...(dash ? { dash } : {}),
      ...(label ? { label: plainMath(label) } : {}),
      ...(this.has(item.when) ? { when: this.condition(item.when) } : {}),
    };
  }

  color(value: Loose | undefined): ColorName | undefined {
    return COLORS[asText(value)?.trim().toLowerCase() ?? ""];
  }

  /** `切点 ({t}, {f(t)})`：花括号里是算式，`{t:3}` 是三位小数。 */
  text(value: string): TextPart[] {
    const source = plainMath(value);
    const parts: TextPart[] = [];
    let at = 0;
    for (const match of source.matchAll(/(?<![_^])\{([^{}]+)\}/g)) {
      if (match.index > at) parts.push({ text: source.slice(at, match.index) });
      const format = /^(.*?)(?::\s*\.?(\d)f?)?$/.exec(match[1].trim());
      const body = format?.[1] ?? match[1];
      try {
        const name = plainName(body);
        parts.push({ value: this.expr(body), digits: format?.[2] ? Number(format[2]) : 2, ...(this.paramNames.has(name) ? { param: name } : {}) });
      } catch (error) {
        this.skip(`文字里的 {${match[1]}}`, error);
        parts.push({ text: match[1] });
      }
      at = match.index + match[0].length;
    }
    if (at < source.length) parts.push({ text: source.slice(at) });
    return parts;
  }

  /** 老师自己起的名字：`f(x)=…`、`k=1/t`、`A=(1,2)`。后面定义的可以先用。 */
  define(defs: Loose | undefined, points: Loose | undefined): void {
    type Pending = { what: string; run: () => void };
    const pending: Pending[] = [];
    const add = (left: string, right: Loose) => {
      const call = /^\s*([\p{L}][\p{L}\d_{}]*)\s*\(([^()]*)\)\s*$/u.exec(left);
      if (call) {
        const params = call[2].split(/[,，]/).map(plainName).filter(Boolean);
        pending.push({ what: left, run: () => this.fns.set(plainName(call[1]), { params, body: this.expr(right, params) }) });
        return;
      }
      const name = plainName(left);
      if (Array.isArray(right) || (typeof right === "string" && /^\s*[（(].*[,，].*[)）]\s*$/.test(right) && splitTop(right.trim().slice(1, -1)).length > 1)) {
        pending.push({ what: left, run: () => this.points.set(name, this.point(right)) });
        return;
      }
      pending.push({
        what: left,
        run: () => {
          const fn = this.expr(right);
          if (this.paramNames.has(name)) throw new ExprError("和能调的量重名");
          this.vars.add(name);
          this.constants.push({ name, fn });
        },
      });
    };
    const addAll = (value: Loose | undefined) => {
      if (isDict(value)) for (const [left, right] of Object.entries(value)) add(left, right);
      for (const item of Array.isArray(value) || typeof value === "string" ? asList(value) : []) {
        if (isDict(item)) {
          const name = asText(item.name);
          if (name) add(name, item.at ?? item.expr ?? item.value ?? null);
          continue;
        }
        for (const line of typeof item === "string" ? item.split(/[;；\n]/) : []) {
          const cut = /^([^=<>]+)=(?!=)(.+)$/s.exec(line);
          if (cut) add(cut[1], cut[2]);
        }
      }
    };
    addAll(defs);
    addAll(points);
    for (let left = pending; left.length; ) {
      const again: Pending[] = [];
      const errors: unknown[] = [];
      for (const item of left) {
        try {
          item.run();
        } catch (error) {
          again.push(item);
          errors.push(error);
        }
      }
      if (again.length === left.length) {
        again.forEach((item, i) => this.skip(item.what, errors[i]));
        return;
      }
      left = again;
    }
  }

  env(params: Record<string, number>): Env {
    const env: Env = { ...params };
    for (const { name, fn } of this.constants) env[name] = fn(env);
    return env;
  }
}

/** 按最外层的逗号切开。 */
export function splitTop(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (c === "(" || c === "[") depth += 1;
    else if (c === ")" || c === "]") depth -= 1;
    else if ((c === "," || c === "，") && depth === 0) {
      out.push(text.slice(start, i));
      start = i + 1;
    }
  }
  out.push(text.slice(start));
  return out;
}
