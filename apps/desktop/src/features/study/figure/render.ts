import { railPrims, type Size, stiffDrags } from "./drag";
import { withinBudget } from "./expr";
import { renderPlane } from "./plane";
import type { Scene } from "./scene";
import { renderSpace } from "./space";
import type { FigureModel, FigureState } from "./types";

/** 算出一张图此刻的一帧。dragging 是正被拖着的点（参数名连起来）。 */
export function renderFigure(model: FigureModel, state: FigureState, size: Size, dragging: string | null = null): Scene {
  return withinBudget(() => renderFrame(model, state, size, dragging)).result;
}

function renderFrame(model: FigureModel, state: FigureState, size: Size, dragging: string | null): Scene {
  if (model.kind === "plane") return renderPlane(model, state, size.w, size.h, dragging);
  const stiff = stiffDrags(model, state, size);
  return renderSpace(model, state, size.w, size.h, dragging, railPrims(model, state, size, stiff, dragging), new Set(stiff.keys()));
}
