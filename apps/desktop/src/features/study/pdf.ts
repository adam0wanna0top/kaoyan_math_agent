/**
 * 讲义 PDF 的加载、渲染、裁图和抽字（pdf.js）。
 *
 * 坐标约定：圈的位置用“页内比例坐标”表示，x、y、宽、高都是 0–1 之间的
 * 数，相对 PDF 页面在 1 倍缩放下的视口。这样不管讲义显示多宽，存下来的
 * 位置都一样，裁图和抽字也都按它算。
 */
import {
  getDocument,
  GlobalWorkerOptions,
  type PDFDocumentProxy,
  type PDFPageProxy,
} from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

GlobalWorkerOptions.workerSrc = workerUrl;

/** cmaps、标准字体、wasm 解码器的位置；构建时由 vite 插件复制到 `pdfjs/`。 */
const ASSET_BASE = import.meta.env.DEV ? "/node_modules/pdfjs-dist/" : "./pdfjs/";

export type PageRect = { x: number; y: number; width: number; height: number };

export type StudyPdf = PDFDocumentProxy;

export async function loadPdf(bytes: Uint8Array): Promise<StudyPdf> {
  // pdf.js 会把传进去的缓冲区转给 worker，这里给它一份拷贝，调用方的字节不受影响。
  const task = getDocument({
    data: bytes.slice(),
    cMapUrl: `${ASSET_BASE}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${ASSET_BASE}standard_fonts/`,
    wasmUrl: `${ASSET_BASE}wasm/`,
  });
  return task.promise;
}

/** PDF 打不开时给学生看的原因：有密码，或文件损坏。 */
export function pdfLoadFailureReason(error: unknown): "password" | "broken" {
  const name = (error as { name?: string } | null)?.name;
  return name === "PasswordException" ? "password" : "broken";
}

/** 关掉一份讲义：释放 worker 里的文档和渲染缓存。 */
export function closePdf(pdf: StudyPdf): void {
  void pdf.loadingTask.destroy().catch(() => undefined);
}

export async function pageAspect(pdf: StudyPdf, pageNumber: number): Promise<number> {
  const page = await pdf.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1 });
  return viewport.height / viewport.width;
}

/**
 * 把一页画进 canvas，宽度按 `cssWidth`，清晰度按设备像素比。返回的
 * `cancel` 用来在页面滑走或尺寸变了时停下还没画完的那次。
 */
export function startRenderPage(
  page: PDFPageProxy,
  canvas: HTMLCanvasElement,
  cssWidth: number,
  pixelRatio = window.devicePixelRatio || 1,
): { promise: Promise<void>; cancel: () => void } {
  const base = page.getViewport({ scale: 1 });
  const scale = (cssWidth / base.width) * pixelRatio;
  const viewport = page.getViewport({ scale });
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  const context = canvas.getContext("2d");
  if (!context) return { promise: Promise.reject(new Error("canvas 2d 不可用")), cancel: () => undefined };
  const task = page.render({ canvas, canvasContext: context, viewport });
  return { promise: task.promise, cancel: () => task.cancel() };
}

export async function renderPage(
  page: PDFPageProxy,
  canvas: HTMLCanvasElement,
  cssWidth: number,
  pixelRatio?: number,
): Promise<void> {
  await startRenderPage(page, canvas, cssWidth, pixelRatio).promise;
}

async function renderOffscreen(pdf: StudyPdf, pageNumber: number, pixelWidth: number) {
  const page = await pdf.getPage(pageNumber);
  const canvas = document.createElement("canvas");
  await renderPage(page, canvas, pixelWidth, 1);
  return canvas;
}

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("图片生成失败"))), type, quality);
  });
}

/** 书架封面：第一页的小图。 */
export async function renderCover(pdf: StudyPdf): Promise<string> {
  const canvas = await renderOffscreen(pdf, 1, 300);
  return canvas.toDataURL("image/jpeg", 0.8);
}

export type RegionImages = {
  /** 圈出的那块，周围留一点边，橙色框标出圈的位置。PNG。 */
  crop: Blob;
  /** 给对话气泡显示的同一块小图。 */
  cropDataUrl: string;
  /** 整页。JPEG。 */
  page: Blob;
};

const MARK = "#ee7d00";

function drawRing(context: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, lineWidth: number) {
  const radius = Math.min(w, h) * 0.25;
  context.save();
  context.fillStyle = "rgba(255, 190, 40, 0.16)";
  context.strokeStyle = MARK;
  context.lineWidth = lineWidth;
  context.beginPath();
  context.roundRect(x, y, w, h, radius);
  context.fill();
  context.stroke();
  context.restore();
}

/**
 * 按圈的位置裁出一块，同时出一张整页图。整页图上也画出圈，模型能对上
 * “这里”在整页的哪儿。
 */
export async function renderRegionImages(
  pdf: StudyPdf,
  pageNumber: number,
  rect: PageRect,
): Promise<RegionImages> {
  const pageCanvas = await renderOffscreen(pdf, pageNumber, 1600);
  const W = pageCanvas.width;
  const H = pageCanvas.height;

  const margin = 0.03;
  const left = Math.max(0, rect.x - margin);
  const top = Math.max(0, rect.y - margin * (W / H));
  const right = Math.min(1, rect.x + rect.width + margin);
  const bottom = Math.min(1, rect.y + rect.height + margin * (W / H));
  const sx = Math.floor(left * W);
  const sy = Math.floor(top * H);
  const sw = Math.max(1, Math.ceil((right - left) * W));
  const sh = Math.max(1, Math.ceil((bottom - top) * H));

  const crop = document.createElement("canvas");
  crop.width = sw;
  crop.height = sh;
  const cropContext = crop.getContext("2d");
  if (!cropContext) throw new Error("canvas 2d 不可用");
  cropContext.fillStyle = "#fff";
  cropContext.fillRect(0, 0, sw, sh);
  cropContext.drawImage(pageCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
  drawRing(cropContext, rect.x * W - sx, rect.y * H - sy, rect.width * W, rect.height * H, 4);

  const marked = document.createElement("canvas");
  marked.width = W;
  marked.height = H;
  const markedContext = marked.getContext("2d");
  if (!markedContext) throw new Error("canvas 2d 不可用");
  markedContext.drawImage(pageCanvas, 0, 0);
  drawRing(markedContext, rect.x * W, rect.y * H, rect.width * W, rect.height * H, 5);

  // 气泡里的小图不用太大。
  const thumbScale = Math.min(1, 520 / sw);
  const thumb = document.createElement("canvas");
  thumb.width = Math.max(1, Math.round(sw * thumbScale));
  thumb.height = Math.max(1, Math.round(sh * thumbScale));
  thumb.getContext("2d")?.drawImage(crop, 0, 0, thumb.width, thumb.height);

  return {
    crop: await canvasBlob(crop, "image/png"),
    cropDataUrl: thumb.toDataURL("image/png"),
    page: await canvasBlob(marked, "image/jpeg", 0.85),
  };
}

/** 不圈直接问时带上的整页图。 */
export async function renderPageImage(pdf: StudyPdf, pageNumber: number): Promise<Blob> {
  const canvas = await renderOffscreen(pdf, pageNumber, 1600);
  return canvasBlob(canvas, "image/jpeg", 0.85);
}

type TextItem = { str: string; transform: number[]; width: number; height: number };

function isTextItem(item: unknown): item is TextItem {
  return !!item && typeof (item as TextItem).str === "string" && Array.isArray((item as TextItem).transform);
}

/**
 * 抽出整页文字和圈内文字。公式在 PDF 里常常抽不成样子，只作补充，
 * 模型以图片为准。
 */
export async function extractText(
  pdf: StudyPdf,
  pageNumber: number,
  rect?: PageRect,
): Promise<{ page: string; region: string }> {
  const page = await pdf.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const pageParts: string[] = [];
  const regionParts: string[] = [];
  for (const item of content.items) {
    if (!isTextItem(item) || !item.str.trim()) continue;
    pageParts.push(item.str);
    if (!rect) continue;
    // PDF 坐标原点在左下角，换成视口坐标再比。
    const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
    const cx = (x + item.width / 2) / viewport.width;
    const cy = (y - item.height / 2) / viewport.height;
    if (cx >= rect.x && cx <= rect.x + rect.width && cy >= rect.y && cy <= rect.y + rect.height) {
      regionParts.push(item.str);
    }
  }
  const tidy = (parts: string[], limit: number) => parts.join(" ").replace(/\s+/g, " ").trim().slice(0, limit);
  return { page: tidy(pageParts, 3000), region: tidy(regionParts, 800) };
}
