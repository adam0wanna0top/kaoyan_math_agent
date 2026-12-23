/**
 * 对话里每张图现在是什么身份：老师正讲着的只有一张大图，前几步的缩成小图，
 * 学生说不对、已经重画的收成一行。只看对话内容，所以重开应用后结果一样。
 */
import type { FigureRole } from "./FigureCard";
import { parseFigure } from "./spec";

export type RoleItem =
  | { type: "student"; kind: string; text: string }
  | { type: "teacher"; figures: { key: string; source?: string; drawing: boolean }[] }
  | { type: "other" };

const SAID_WRONG = /图.{0,8}(不对|错|不准|有问题)|画(错|得不对|的不对)/;

export type FigureRoles = {
  current: string | null;
  roles: Map<string, { role: FigureRole; previous?: string }>;
};

export function figureRoles(items: RoleItem[]): FigureRoles {
  const roles: FigureRoles["roles"] = new Map();
  let current: string | null = null;
  let saidWrong = false;
  const demote = (role: FigureRole) => {
    const known = current && roles.get(current);
    if (known) known.role = role;
  };
  for (const item of items) {
    if (item.type === "student") {
      saidWrong = SAID_WRONG.test(item.text);
      // 圈了别处来问，是新的一题，不接着上一张图画。
      if (item.kind === "circle") {
        demote("past");
        current = null;
      }
    } else if (item.type === "teacher") {
      for (const figure of item.figures) {
        if (figure.drawing || figure.source === undefined) continue;
        const parsed = parseFigure(figure.source);
        if (!parsed.ok) continue;
        const redraw = parsed.model.redraw || saidWrong;
        demote(redraw ? "wrong" : "past");
        roles.set(figure.key, { role: "current", ...(current && !redraw ? { previous: current } : {}) });
        current = figure.key;
        saidWrong = false;
      }
    }
  }
  return { current, roles };
}
