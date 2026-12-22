/**
 * 讲义上的一次按下，是“画圈”还是“滑讲义”。
 *
 * - Apple Pencil（pen）直接圈；Mac 上调试时鼠标也当笔。
 * - 手指（touch）平时滑讲义；点了“圈”按钮之后这一下才画圈。
 * - 调试版的“笔”开关打开时，手指也当笔：模拟器里没有 Apple Pencil，
 *   靠它测笔的那条路。只模拟分流，不模拟压感、倾斜、防误触。
 */
export type PointerRouteOptions = {
  /** 手指点了“圈”按钮，正在等着画一圈。 */
  fingerCircling: boolean;
  /** 调试开关：手指按笔处理。正式版里恒为 false。 */
  touchAsPen: boolean;
};

export function drawsCircle(pointerType: string, options: PointerRouteOptions): boolean {
  if (pointerType === "pen" || pointerType === "mouse") return true;
  if (pointerType === "touch") return options.touchAsPen || options.fingerCircling;
  return false;
}

/** 手指拖动是否要被拦住（不滚讲义）：正在用手指圈，或手指被当成笔。 */
export function blocksTouchScroll(options: PointerRouteOptions): boolean {
  return options.touchAsPen || options.fingerCircling;
}
