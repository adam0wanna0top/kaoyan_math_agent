/** 摆标签：在锚点周围试 16 个方向，挑最不压线、不压字、不出框的一个。 */
import { textWidth } from "./format";
import type { Prim } from "./scene";

export type LabelWish = {
  /** 依次试的锚点；曲线可以给好几处。 */
  spots: [number, number][];
  text: string;
  size: number;
  color: string;
  /** 离锚点至少多远（能拖的点有光圈，要让开）。 */
  gap?: number;
  /** 尽量往这个点的反方向摆，字母就不会挤进图形里面。 */
  away?: [number, number];
  /** 尽量摆到填色的面外面去：面、线的名字压在图形上，几样东西一多就挤成一团。 */
  outside?: boolean;
};

export function segmentDistance(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

export class LabelLayout {
  readonly placed: { x: number; y: number; w: number; h: number }[] = [];
  readonly prims: Prim[] = [];
  readonly w: number;
  readonly h: number;
  /** 要让开的线：[ax, ay, bx, by, …]。 */
  readonly lines: number[] = [];
  readonly dots: [number, number][] = [];
  /** 这一点上有没有填色的面。 */
  covered: ((x: number, y: number) => boolean) | null = null;

  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
  }

  /** 折线抽稀后记下来。 */
  avoidLine(pts: number[], every = 14): void {
    // 线多到这个地步，标签让不让得开已经没区别，别为它拖慢整张图。
    if (this.lines.length > 4000) return;
    let ax = pts[0];
    let ay = pts[1];
    for (let i = 2; i < pts.length; i += 2) {
      const far = Math.hypot(pts[i] - ax, pts[i + 1] - ay);
      if (far < every && i < pts.length - 2) continue;
      if (Math.max(ax, pts[i]) > -20 && Math.min(ax, pts[i]) < this.w + 20 && Math.max(ay, pts[i + 1]) > -20 && Math.min(ay, pts[i + 1]) < this.h + 20) this.lines.push(ax, ay, pts[i], pts[i + 1]);
      ax = pts[i];
      ay = pts[i + 1];
    }
  }

  /** 位置固定的字（坐标轴名、老师指定位置的文字），别的标签让着它。 */
  fixed(x: number, y: number, text: string, size: number, color: string): void {
    const w = textWidth(text, size);
    const px = Math.min(this.w - w / 2 - 3, Math.max(w / 2 + 3, x));
    const py = Math.min(this.h - size / 2 - 1, Math.max(size / 2 + 1, y));
    this.placed.push({ x: px, y: py, w, h: size });
    this.prims.push({ t: "label", x: px, y: py, text, size, color });
  }

  add({ spots, text, size, color, gap = 0, away, outside }: LabelWish): void {
    const w = textWidth(text, size);
    let best: { bad: number; x: number; y: number } | null = null;
    spots.forEach(([ax, ay], order) => {
      for (let k = 0; k < 16; k += 1) {
        const cx = Math.cos((k * Math.PI) / 8);
        const cy = Math.sin((k * Math.PI) / 8);
        const x = ax + cx * (size * 0.45 + w / 2 + gap);
        const y = ay + cy * (size * 0.95 + gap);
        let bad = order * 5;
        if (outside && this.covered) for (const dx of [-w / 2, -w / 4, 0, w / 4, w / 2]) if (this.covered(x + dx, y)) bad += 9;
        if (away) {
          const ox = ax - away[0];
          const oy = ay - away[1];
          bad -= ((cx * ox + cy * oy) / (Math.hypot(ox, oy) || 1)) * 12;
        }
        if (x < w / 2 + 2 || x > this.w - w / 2 - 2 || y < size / 2 || y > this.h - size / 2) bad += 200;
        for (const other of this.placed) if (Math.abs(other.x - x) < (other.w + w) / 2 + 2 && Math.abs(other.y - y) < (other.h + size) / 2 + 1) bad += 80;
        for (const [px, py] of this.dots) if (px !== ax || py !== ay) bad += Math.max(0, size * 0.8 + w / 4 - Math.hypot(px - x, py - y)) * 2;
        for (let i = 0; i < this.lines.length; i += 4) {
          const [lax, lay, lbx, lby] = [this.lines[i], this.lines[i + 1], this.lines[i + 2], this.lines[i + 3]];
          // 字宽的话，看左、中、右三处离线多近。
          for (const dx of w > size * 1.4 ? [-w / 3, 0, w / 3] : [0]) bad += Math.max(0, size * 0.62 - segmentDistance(x + dx, y, lax, lay, lbx, lby)) * 1.5;
        }
        if (!best || bad < best.bad) best = { bad, x, y };
      }
    });
    if (!best) return;
    const { x, y } = best as { x: number; y: number };
    this.placed.push({ x, y, w, h: size });
    this.prims.push({ t: "label", x, y, text, size, color });
  }
}
