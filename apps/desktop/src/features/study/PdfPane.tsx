/**
 * 左边的讲义：一页页上下滑动，在上面圈。
 *
 * - Apple Pencil 直接圈（pointerType 为 pen；在 Mac 上调试时鼠标也当笔）。
 * - 手指先点左下角的“圈”，拖一圈就是圈选，圈完自动退出。
 * - 调试版左上角有“笔 / 手指”开关：切到“笔”时手指也当笔直接圈（见 DebugInputToggle）。
 * - 抬笔后笔迹变成一个圆角框，旁边弹出快捷问题。
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PDFPageProxy } from "pdfjs-dist";
import { nudgeIntoView, placeAskPopover } from "./ask-popover";
import { DebugInputToggle, shellAllowsDebugTools, type DebugInputMode } from "./DebugInputToggle";
import { blocksTouchScroll, drawsCircle } from "./pointer-route";
import { startRenderPage, type PageRect, type StudyPdf } from "./pdf";
import { IconCircle, IconKeyboard } from "./study-icons";

export type Circle = { page: number; rect: PageRect; asked: boolean };

export const QUICK_QUESTIONS = ["这是什么意思？", "这一步怎么来的？", "为什么能这样做？"];

const PAGE_GAP = 22;
const PAD_TOP = 24;
const PAD_BOTTOM = 120;
const MAX_PAGE_WIDTH = 900;
/** 当前页前后各保留几页的画面，其余释放，省内存。 */
const RENDER_RADIUS = 2;
const POP_WIDTH = 236;
const POP_HEIGHT = 230;
const HOME_INDICATOR_ALLOWANCE = 16;

type Props = {
  pdf: StudyPdf | null;
  pageCount: number;
  initialPage: number;
  onPageChange: (page: number) => void;
  circle: Circle | null;
  onCircle: (circle: Circle | null) => void;
  onQuickQuestion: (text: string) => void;
  onTypeInstead: () => void;
};

type Point = { x: number; y: number };

export function PdfPane({
  pdf,
  pageCount,
  initialPage,
  onPageChange,
  circle,
  onCircle,
  onQuickQuestion,
  onTypeInstead,
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const pagesRef = useRef<HTMLDivElement>(null);
  const [paneWidth, setPaneWidth] = useState(0);
  const [aspects, setAspects] = useState<number[]>([]);
  const [current, setCurrent] = useState(initialPage);
  const [indicator, setIndicator] = useState(false);
  const [fingerMode, setFingerMode] = useState(false);
  // 只有调试构建才可能为 true：正式构建里整个条件被替换成常量 false。
  const [showDebugInput] = useState(() => import.meta.env.MODE === "debug" && shellAllowsDebugTools());
  const [debugInput, setDebugInput] = useState<DebugInputMode>("finger");
  const route = { fingerCircling: fingerMode, touchAsPen: showDebugInput && debugInput === "pen" };
  const [stroke, setStroke] = useState<Point[] | null>(null);
  const [popOpen, setPopOpen] = useState(false);
  // 圈完那一刻讲义看得见的范围；小窗要整个落在里面。
  const [popView, setPopView] = useState<{ top: number; height: number } | null>(null);
  const drawing = useRef<{ pointerId: number; points: Point[] } | null>(null);
  const lastDrawAt = useRef(0);
  const restored = useRef(false);
  const indicatorTimer = useRef<number | undefined>(undefined);

  // 讲义栏宽度。
  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setPaneWidth(element.clientWidth));
    observer.observe(element);
    setPaneWidth(element.clientWidth);
    return () => observer.disconnect();
  }, []);

  // 每页的高宽比。先按第一页估，读到真实值再换。
  useEffect(() => {
    if (!pdf) return;
    let cancelled = false;
    void (async () => {
      const first = await pdf.getPage(1);
      const base = first.getViewport({ scale: 1 });
      const fallback = base.height / base.width;
      const list = Array.from({ length: pdf.numPages }, () => fallback);
      if (!cancelled) setAspects([...list]);
      for (let i = 2; i <= pdf.numPages; i += 1) {
        const page = await pdf.getPage(i);
        const viewport = page.getViewport({ scale: 1 });
        list[i - 1] = viewport.height / viewport.width;
        if (cancelled) return;
        if (i % 16 === 0 || i === pdf.numPages) setAspects([...list]);
      }
    })().catch((error: unknown) => console.warn("[study] 读页面尺寸失败", error));
    return () => {
      cancelled = true;
    };
  }, [pdf]);

  const pageWidth = Math.max(200, Math.min(MAX_PAGE_WIDTH, paneWidth - 48));
  const layout = useMemo(() => {
    let top = PAD_TOP;
    return aspects.map((aspect) => {
      const height = Math.round(pageWidth * aspect);
      const box = { top, height };
      top += height + PAGE_GAP;
      return box;
    });
  }, [aspects, pageWidth]);
  const totalHeight = layout.length ? layout[layout.length - 1].top + layout[layout.length - 1].height + PAD_BOTTOM : 0;
  const pageLeft = Math.max(24, (paneWidth - pageWidth) / 2);

  // 打开时回到上次看到的那一页。
  useLayoutEffect(() => {
    if (restored.current || !layout.length || !scrollRef.current) return;
    const index = Math.min(layout.length, Math.max(1, initialPage)) - 1;
    scrollRef.current.scrollTop = Math.max(0, layout[index].top - PAD_TOP);
    restored.current = true;
  }, [layout, initialPage]);

  const pageAt = useCallback(
    (y: number) => {
      for (let i = 0; i < layout.length; i += 1) {
        if (y < layout[i].top + layout[i].height + PAGE_GAP / 2) return i + 1;
      }
      return Math.max(1, layout.length);
    },
    [layout],
  );

  const onScroll = () => {
    const element = scrollRef.current;
    if (!element || !layout.length) return;
    const page = pageAt(element.scrollTop + element.clientHeight / 2);
    if (page !== current) {
      setCurrent(page);
      onPageChange(page);
    }
    setIndicator(true);
    window.clearTimeout(indicatorTimer.current);
    indicatorTimer.current = window.setTimeout(() => setIndicator(false), 1200);
  };

  // iPad 上 Apple Pencil 拖动默认会滚动页面；笔落下时拦住，手指照常滑。
  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const onTouchStart = (event: TouchEvent) => {
      const stylus = Array.from(event.touches).some(
        (touch) => (touch as Touch & { touchType?: string }).touchType === "stylus",
      );
      if (stylus) event.preventDefault();
    };
    element.addEventListener("touchstart", onTouchStart, { passive: false });
    return () => element.removeEventListener("touchstart", onTouchStart);
  }, []);

  const localPoint = (event: React.PointerEvent): Point => {
    const rect = pagesRef.current!.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const canDraw = (event: React.PointerEvent) => drawsCircle(event.pointerType, route);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!pdf || !canDraw(event) || (event.target as HTMLElement).closest(".study-ask-pop")) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drawing.current = { pointerId: event.pointerId, points: [localPoint(event)] };
    setStroke([localPoint(event)]);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = drawing.current;
    if (!state || state.pointerId !== event.pointerId) return;
    const coalesced = event.nativeEvent.getCoalescedEvents?.() ?? [];
    const rect = pagesRef.current!.getBoundingClientRect();
    const extra = coalesced.map((e) => ({ x: e.clientX - rect.left, y: e.clientY - rect.top }));
    state.points.push(...(extra.length ? extra : [localPoint(event)]));
    setStroke([...state.points]);
  };

  const finishDrawing = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = drawing.current;
    if (!state || state.pointerId !== event.pointerId) return;
    drawing.current = null;
    setStroke(null);
    lastDrawAt.current = Date.now();
    const xs = state.points.map((p) => p.x);
    const ys = state.points.map((p) => p.y);
    const box = { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
    // 只是点了一下（没拖出范围）不算圈：清掉已有的圈。
    if (box.right - box.left < 12 && box.bottom - box.top < 12) {
      if (circle) {
        onCircle(null);
        setPopOpen(false);
      }
      return;
    }
    const page = pageAt((box.top + box.bottom) / 2);
    const slot = layout[page - 1];
    if (!slot) return;
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    const x0 = clamp((box.left - pageLeft) / pageWidth);
    const x1 = clamp((box.right - pageLeft) / pageWidth);
    const y0 = clamp((box.top - slot.top) / slot.height);
    const y1 = clamp((box.bottom - slot.top) / slot.height);
    if (x1 - x0 < 0.01 || y1 - y0 < 0.005) return;
    onCircle({ page, rect: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }, asked: false });
    const scroller = scrollRef.current;
    setPopView(scroller ? { top: scroller.scrollTop, height: scroller.clientHeight } : null);
    setPopOpen(true);
    // 手指圈完自动退出，手指恢复滑动。
    setFingerMode(false);
  };

  const onPagesClick = (event: React.MouseEvent) => {
    if (Date.now() - lastDrawAt.current < 400) return;
    if ((event.target as HTMLElement).closest(".study-ask-pop")) return;
    // 点讲义空白处：圈、弹出框、小标签一起消失。
    if (circle && !circle.asked) onCircle(null);
    setPopOpen(false);
  };

  // 圈换了或被清掉时，弹出框跟着收。
  useEffect(() => {
    if (!circle || circle.asked) setPopOpen(false);
  }, [circle]);

  const ringBox = circle && layout[circle.page - 1]
    ? {
        left: pageLeft + circle.rect.x * pageWidth,
        top: layout[circle.page - 1].top + circle.rect.y * layout[circle.page - 1].height,
        width: circle.rect.width * pageWidth,
        height: circle.rect.height * layout[circle.page - 1].height,
      }
    : null;

  // 弹出框贴在圈旁边，并且整个落在看得见的范围里（靠近屏幕底边时往上收）。
  const popPosition = ringBox
    ? placeAskPopover(
        ringBox,
        { paneWidth, viewTop: popView?.top ?? 0, viewHeight: popView?.height ?? totalHeight },
        { width: POP_WIDTH, height: POP_HEIGHT },
      )
    : null;

  // 估算的位置再按小窗实际大小核对一次：底边或顶边露出屏幕就挪回来。
  const popRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = popRef.current;
    const scroller = scrollRef.current;
    if (!element || !scroller) return;
    element.style.transform = "";
    const box = element.getBoundingClientRect();
    const area = scroller.getBoundingClientRect();
    const viewport = window.visualViewport;
    const visibleBottom = Math.min(
      area.bottom,
      window.innerHeight,
      viewport ? viewport.offsetTop + viewport.height : Number.POSITIVE_INFINITY,
    );
    // 底边再让出 iPad 底部横条那一溜（网页铺到了屏幕最底下）。
    const shift = nudgeIntoView(box, Math.max(area.top, 0), visibleBottom - HOME_INDICATOR_ALLOWANCE);
    if (shift) element.style.transform = `translateY(${shift}px)`;
  }, [popOpen, popPosition?.left, popPosition?.top]);

  const strokePath = stroke && stroke.length > 1
    ? `M${stroke.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join("L")}`
    : null;

  return (
    <section className="study-lecture">
      <div className="study-lecture-scroll" ref={scrollRef} onScroll={onScroll}>
        <div
          ref={pagesRef}
          className={`study-pages${blocksTouchScroll(route) ? " drawing" : ""}`}
          style={{ height: totalHeight || "100%" }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={finishDrawing}
          onPointerCancel={finishDrawing}
          onClick={onPagesClick}
        >
          {!pdf ? <div className="study-lecture-loading">正在打开讲义…</div> : null}
          {pdf &&
            layout.map((slot, index) => (
              <PdfPageView
                key={index}
                pdf={pdf}
                pageNumber={index + 1}
                left={pageLeft}
                top={slot.top}
                width={pageWidth}
                height={slot.height}
                active={Math.abs(index + 1 - current) <= RENDER_RADIUS}
              />
            ))}
          {ringBox && circle ? (
            <div
              className={`study-ring${circle.asked ? " asked" : ""}`}
              style={{ left: ringBox.left, top: ringBox.top, width: ringBox.width, height: ringBox.height }}
            />
          ) : null}
          {strokePath ? (
            <svg className="study-ink" width="100%" height="100%" aria-hidden>
              <path d={strokePath} />
            </svg>
          ) : null}
          {popOpen && popPosition && circle && !circle.asked ? (
            <div ref={popRef} className="study-ask-pop" style={popPosition}>
              <div className="study-ask-pop-h">问问圈出的这里</div>
              {QUICK_QUESTIONS.map((question) => (
                <button
                  key={question}
                  type="button"
                  className="q"
                  onClick={() => {
                    setPopOpen(false);
                    onQuickQuestion(question);
                  }}
                >
                  {question}
                </button>
              ))}
              <button
                type="button"
                className="type"
                onClick={() => {
                  setPopOpen(false);
                  onTypeInstead();
                }}
              >
                <IconKeyboard />
                自己打字问…
              </button>
            </div>
          ) : null}
        </div>
      </div>
      <div className={`study-page-ind${indicator ? " on" : ""}`}>
        第 {current} / {pageCount} 页
      </div>
      {fingerMode ? <div className="study-finger-tip">用手指圈出看不懂的地方</div> : null}
      {import.meta.env.MODE === "debug" && showDebugInput ? (
        <DebugInputToggle
          mode={debugInput}
          onChange={(mode) => {
            setDebugInput(mode);
            setFingerMode(false);
          }}
        />
      ) : null}
      <button
        type="button"
        className={`study-finger-btn${fingerMode ? " on" : ""}`}
        onClick={() => setFingerMode((on) => !on)}
        aria-pressed={fingerMode}
      >
        <IconCircle />圈
      </button>
    </section>
  );
}

/** 一页讲义。只有靠近当前页时才画，离远了释放画面。 */
function PdfPageView({
  pdf,
  pageNumber,
  left,
  top,
  width,
  height,
  active,
}: {
  pdf: StudyPdf;
  pageNumber: number;
  left: number;
  top: number;
  width: number;
  height: number;
  active: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [drawn, setDrawn] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!active) {
      canvas.width = 0;
      canvas.height = 0;
      setDrawn(false);
      return;
    }
    let cancelled = false;
    let cancelRender: (() => void) | null = null;
    void (async () => {
      const page: PDFPageProxy = await pdf.getPage(pageNumber);
      if (cancelled) return;
      const task = startRenderPage(page, canvas, width);
      cancelRender = task.cancel;
      await task.promise;
      if (!cancelled) setDrawn(true);
    })().catch((error: unknown) => {
      const name = (error as { name?: string } | null)?.name;
      if (!cancelled && name !== "RenderingCancelledException") {
        console.warn("[study] 画页面失败", pageNumber, error);
      }
    });
    return () => {
      cancelled = true;
      cancelRender?.();
    };
  }, [pdf, pageNumber, width, active]);

  return (
    <div className="study-page" style={{ left, top, width, height }} data-page={pageNumber}>
      <canvas ref={canvasRef} style={{ width, height, opacity: drawn ? 1 : 0 }} />
    </div>
  );
}
