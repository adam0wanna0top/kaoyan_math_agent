/** 一帧画面：按顺序画的图元。画布、测试和截图都用它，几何部分不碰浏览器接口。 */
import type { ColorName } from "./types";

export type Prim =
  | { t: "fill"; pts: number[]; color: string }
  | { t: "line"; pts: number[]; color: string; width: number; dash?: number[] }
  | { t: "dot"; x: number; y: number; r: number; color: string; hollow?: boolean }
  | { t: "knob"; x: number; y: number; off: boolean; on: boolean }
  | { t: "label"; x: number; y: number; text: string; size: number; color: string }
  | { t: "raster"; data: Uint8ClampedArray<ArrayBuffer>; w: number; h: number };

export type Scene = {
  prims: Prim[];
  /** 除坐标轴外真正画出来几样东西；一样都没有就算没画出来。 */
  drawn: number;
};

export const INK: Record<ColorName, string> = {
  green: "#0f7b6c", blue: "#1f6fb2", pink: "#b5347c", olive: "#6b7a00", gray: "#767c83", black: "#33383e",
};
/** 字要比线深一点才看得清。 */
export const TEXT_INK: Record<ColorName, string> = { ...INK, green: "#0a5247", black: "#1f2328" };
export const RGB: Record<ColorName, [number, number, number]> = {
  green: [15, 123, 108], blue: [31, 111, 178], pink: [181, 52, 124], olive: [128, 140, 20], gray: [118, 124, 131], black: [70, 78, 88],
};
export const rgba = (color: ColorName, alpha: number) => `rgba(${RGB[color].join(",")},${alpha})`;

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const DEG = Math.PI / 180;

/** 放大时字和线跟着大一点。 */
export const textScale = (width: number) => (width > 520 ? 1.3 : 1);

/** 在 [lo, hi] 里挑整齐的刻度。 */
export function niceTicks(lo: number, hi: number, count: number): number[] {
  const raw = (hi - lo) / Math.max(1, count);
  const base = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * base).find((s) => s >= raw * 0.999) ?? base * 10;
  const out: number[] = [];
  for (let i = Math.ceil(lo / step - 1e-9); i * step <= hi + step * 1e-9; i += 1) out.push(i * step);
  return out;
}
