/** 把一帧画面画到画布上。 */
import { textRuns } from "./format";
import { INK, type Prim, type Scene } from "./scene";

const TEXT_FONT = '"PingFang SC", "Noto Sans SC", sans-serif';
const MATH_FONT = `KaTeX_Math, "Times New Roman", ${TEXT_FONT}`;
const UPRIGHT_FONT = `KaTeX_Main, "Times New Roman", ${TEXT_FONT}`;

/** 字母用斜体，数字、括号和中文用正体，和公式里一样。 */
function pieces(text: string): { text: string; font: (size: number) => string }[] {
  return (text.match(/[A-Za-zα-ωΑ-Ω]+|[^A-Za-zα-ωΑ-Ω]+/g) ?? []).map((part) => {
    if (!/^[A-Za-zα-ωΑ-Ω]/.test(part)) return { text: part, font: (size) => `${size}px ${UPRIGHT_FONT}` };
    // sin、ln 这类函数名是正体。
    if (/^(sin|cos|tan|cot|sec|csc|arcsin|arccos|arctan|ln|log|lg|exp|max|min|lim)$/.test(part)) return { text: part, font: (size) => `${size}px ${UPRIGHT_FONT}` };
    return { text: part, font: (size) => `italic ${size}px ${MATH_FONT}` };
  });
}

function drawLabel(ctx: CanvasRenderingContext2D, prim: Extract<Prim, { t: "label" }>): void {
  const parts = textRuns(prim.text).flatMap((run) => {
    const size = run.shift === "none" ? prim.size : prim.size * 0.68;
    const dy = run.shift === "sub" ? prim.size * 0.26 : run.shift === "sup" ? -prim.size * 0.34 : 0;
    return pieces(run.text).map((piece) => {
      const font = piece.font(size);
      ctx.font = font;
      return { text: piece.text, font, dy, w: ctx.measureText(piece.text).width };
    });
  });
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  for (const stroke of [true, false]) {
    let x = prim.x - parts.reduce((sum, part) => sum + part.w, 0) / 2;
    for (const part of parts) {
      ctx.font = part.font;
      if (stroke) {
        ctx.strokeStyle = "rgba(255,255,255,.92)";
        ctx.lineWidth = 4;
        ctx.strokeText(part.text, x, prim.y + part.dy);
      } else {
        ctx.fillStyle = prim.color;
        ctx.fillText(part.text, x, prim.y + part.dy);
      }
      x += part.w;
    }
  }
}

function trace(ctx: CanvasRenderingContext2D, pts: number[]): void {
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
}

const circle = (ctx: CanvasRenderingContext2D, x: number, y: number, r: number) => {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
};

export function paintScene(canvas: HTMLCanvasElement, scene: Scene, w: number, h: number, ratio: number): void {
  const [pw, ph] = [Math.round(w * ratio), Math.round(h * ratio)];
  if (canvas.width !== pw) canvas.width = pw;
  if (canvas.height !== ph) canvas.height = ph;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.lineJoin = "round";
  for (const prim of scene.prims) {
    if (prim.t === "fill") {
      if (prim.pts.length < 6) continue;
      trace(ctx, prim.pts);
      ctx.closePath();
      ctx.fillStyle = prim.color;
      ctx.fill();
    } else if (prim.t === "line") {
      if (prim.pts.length < 4) continue;
      trace(ctx, prim.pts);
      ctx.setLineDash(prim.dash ?? []);
      ctx.lineCap = prim.dash ? "butt" : "round";
      ctx.strokeStyle = prim.color;
      ctx.lineWidth = prim.width;
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (prim.t === "dot") {
      circle(ctx, prim.x, prim.y, prim.r);
      ctx.fillStyle = prim.hollow ? "#fff" : prim.color;
      ctx.fill();
      if (prim.hollow) {
        ctx.strokeStyle = prim.color;
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
    } else if (prim.t === "knob") {
      // 能拖的点：白心、绿圈、外面一层光圈。这个角度不好拖时变灰、没有光圈。
      if (!prim.off) {
        circle(ctx, prim.x, prim.y, prim.on ? 22 : 15);
        ctx.fillStyle = `rgba(15,123,108,${prim.on ? 0.22 : 0.14})`;
        ctx.fill();
      }
      circle(ctx, prim.x, prim.y, 7.5);
      ctx.fillStyle = "#fff";
      ctx.fill();
      ctx.strokeStyle = prim.off ? "#9a9fa5" : INK.green;
      ctx.lineWidth = 3;
      ctx.stroke();
    } else if (prim.t === "label") drawLabel(ctx, prim);
    else paintRaster(ctx, prim, w, h);
  }
}

/**
 * 填色先放到一张临时画布，再缩放着贴上去。每张图各用各的临时画布：iOS 会把贴图推迟到
 * 一帧的最后，几张图共用一张的话，先画的图会贴上后画的图的颜色。
 */
const scratches = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();
function paintRaster(ctx: CanvasRenderingContext2D, prim: Extract<Prim, { t: "raster" }>, w: number, h: number): void {
  const scratch = scratches.get(ctx.canvas) ?? document.createElement("canvas");
  scratches.set(ctx.canvas, scratch);
  if (scratch.width !== prim.w) scratch.width = prim.w;
  if (scratch.height !== prim.h) scratch.height = prim.h;
  scratch.getContext("2d")?.putImageData(new ImageData(prim.data, prim.w, prim.h), 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(scratch, 0, 0, w, h);
}
