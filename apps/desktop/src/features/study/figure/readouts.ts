/** 图下面的数值，和带给老师的“图现在的样子”。 */
import { tidy } from "./format";
import type { FigureModel, FigureState, Param, TextPart } from "./types";

/** 参数现在的值；正好在特殊值上时写特殊值的写法，例如 √3。 */
export function paramText(param: Param, value: number, digits = 2): string {
  const snap = param.snaps.find((s) => Math.abs(s.at - value) < 1e-6);
  return snap ? snap.label : tidy(value, digits);
}

/** 拼出一行字；`+ −3` 这种接起来别扭的符号顺手理好。 */
export function partsText(model: FigureModel, state: FigureState, parts: TextPart[]): string {
  const env = model.env(state.params);
  return parts
    .map((part) => {
      if ("text" in part) return part.text;
      if ("write" in part) return part.write(env);
      const param = part.param ? model.params.find((p) => p.name === part.param) : undefined;
      return param ? paramText(param, state.params[param.name], part.digits) : tidy(part.value(env), part.digits);
    })
    .join("")
    .replace(/\+ ?−/g, (m) => (m.includes(" ") ? "− " : "−"))
    .replace(/[−-] ?−/g, (m) => (m.includes(" ") ? "+ " : "+"));
}

export function readoutLines(model: FigureModel, state: FigureState): { text: string; color?: string }[] {
  const env = model.env(state.params);
  return model.readouts.map((line) => {
    const holds = !line.when || !!line.when(env);
    const parts = holds ? line.parts : (line.otherwise ?? []);
    return { text: partsText(model, state, parts), ...(line.color ? { color: line.color } : {}) };
  });
}

const near = (a: number, b: number, span: number) => Math.abs(a - b) <= span * 1e-3;
export const sameAngle = (a: number, b: number) => Math.abs(((((a - b) % 360) + 540) % 360) - 180) < 0.6;

export function isAt(model: FigureModel, state: FigureState, target: { params: Record<string, number>; az?: number; el?: number }): boolean {
  if (!model.params.every((p) => target.params[p.name] === undefined || near(state.params[p.name], target.params[p.name], p.max - p.min))) return false;
  if (model.kind === "plane") return true;
  return (target.az === undefined || sameAngle(state.az, target.az)) && (target.el === undefined || Math.abs(state.el - target.el) < 0.6);
}

/** 学生动过图再提问时，带给老师的话。 */
export function describeFigure(model: FigureModel, state: FigureState): { caption: string; description: string } {
  const values = model.params.map((p) => `${p.label} = ${paramText(p, state.params[p.name])}`);
  const moved = model.params.filter((p) => !near(state.params[p.name], p.home, p.max - p.min));
  const turned = model.kind === "space" && !(sameAngle(state.az, model.home.az) && Math.abs(state.el - model.home.el) < 0.6);
  const lines = [`学生动过你画的图《${model.title}》，图现在的样子：`];
  for (const p of model.params) lines.push(`- ${p.label}（${p.name}）= ${tidy(state.params[p.name], 3)}，你画的时候是 ${tidy(p.home, 3)}`);
  const reads = readoutLines(model, state).map((line) => line.text).filter(Boolean);
  if (reads.length) lines.push(`- 图下面显示：${reads.join("；")}`);
  if (model.kind === "space") lines.push(`- 学生现在从方位角 ${tidy(((state.az % 360) + 360) % 360, 0)}°、仰角 ${tidy(state.el, 0)}° 看这个图${turned ? "" : "（没有转过）"}`);
  lines.push("学生的话可能就是在问图的这个状态。");
  const caption = moved.length || !turned ? values.join("，") || "这张图" : "现在这个角度";
  return { caption, description: lines.join("\n") };
}
