import { isTouchShell } from "../../lib/touch-shell";

/**
 * 是否显示「上岸」的书架和讲义页，而不是桌面版的聊天界面。
 * iPad 应用里总是显示；在 Mac 上调试时可以用 `?surface=study` 打开。
 */
export function isStudyShell(): boolean {
  if (isTouchShell()) return true;
  return new URLSearchParams(window.location.search).get("surface") === "study";
}
