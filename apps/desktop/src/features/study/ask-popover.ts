/**
 * 圈完后快捷问题小窗放在哪：贴着圈，并且整个落在讲义当前看得见的范围里。
 * 坐标都是讲义滚动内容里的像素坐标。
 */

export type Box = { left: number; top: number; width: number; height: number };

export type PopoverView = {
  /** 讲义栏宽度。 */
  paneWidth: number;
  /** 当前滚动位置（看得见的最上沿）。 */
  viewTop: number;
  /** 看得见的高度。 */
  viewHeight: number;
};

const GAP = 12;
const MARGIN = 8;

export function placeAskPopover(
  ring: Box,
  view: PopoverView,
  size: { width: number; height: number },
): { left: number; top: number } {
  const minTop = view.viewTop + MARGIN;
  const maxTop = Math.max(minTop, view.viewTop + view.viewHeight - size.height - MARGIN);
  const clampTop = (top: number) => Math.min(maxTop, Math.max(minTop, top));
  const ringRight = ring.left + ring.width;
  const ringBottom = ring.top + ring.height;

  // 右边放得下：和圈竖直居中，再收进可见范围。
  if (ringRight + GAP + size.width <= view.paneWidth - MARGIN) {
    return { left: ringRight + GAP, top: clampTop(ring.top + ring.height / 2 - size.height / 2) };
  }
  const left = Math.max(MARGIN, Math.min(view.paneWidth - size.width - MARGIN, ring.left));
  // 否则放下面；下面露不全就放上面；都不行就贴着可见范围的边。
  if (ringBottom + GAP + size.height <= view.viewTop + view.viewHeight - MARGIN) {
    return { left, top: ringBottom + GAP };
  }
  if (ring.top - GAP - size.height >= minTop) {
    return { left, top: ring.top - GAP - size.height };
  }
  return { left, top: clampTop(ringBottom + GAP) };
}

/**
 * 按小窗实际画出来的位置算还要上下挪多少，让它落在 [visibleTop, visibleBottom] 里
 * （各留 8px）。可见范围比小窗还矮时，保证顶上的标题和前几个按钮看得见。
 */
export function nudgeIntoView(box: { top: number; bottom: number }, visibleTop: number, visibleBottom: number): number {
  let shift = 0;
  if (box.bottom > visibleBottom - MARGIN) shift = visibleBottom - MARGIN - box.bottom;
  if (box.top + shift < visibleTop + MARGIN) shift = visibleTop + MARGIN - box.top;
  return shift;
}
