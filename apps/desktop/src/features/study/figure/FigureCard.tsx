/** 对话里的一张图：正在画、画不出来、当前的大图、缩小的旧图、画错已重画。 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { FigureStore } from "./figure-store";
import { FigureThumb, FigureView } from "./FigureView";
import { parseFigure } from "./spec";
import "./figure.css";

/** current 是老师正讲着的图；past 是前几步的；wrong 是学生说不对、已经重画的。 */
export type FigureRole = "current" | "past" | "wrong";

type Props = {
  store: FigureStore;
  figureKey: string;
  source?: string;
  drawing: boolean;
  role: FigureRole;
  /** 接着哪张图变过来；只有刚讲出来的图才有。 */
  previous?: string;
};

export function FigureCard({ store, figureKey, source, drawing, role, previous }: Props) {
  useSyncExternalStore(store.subscribe, store.getVersion);
  const [open, setOpen] = useState(false);
  const opened = useRef<HTMLDivElement>(null);
  // 旧图点开后比小卡片高得多，浏览器会让下面的字不动、图往上长：把图拉回眼前。
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => opened.current?.scrollIntoView({ block: "nearest" }));
    return () => cancelAnimationFrame(frame);
  }, [open]);
  if (drawing) {
    return (
      <div className="study-figure waiting">
        <span className="study-dots">
          <i />
          <i />
          <i />
        </span>
        正在画图…
      </div>
    );
  }
  const parsed = source === undefined ? null : parseFigure(source);
  if (!parsed?.ok) return <div className="study-figure-fail">这张图没画出来，我先用文字讲。</div>;
  const figure = store.get(figureKey, parsed.model, previous);
  if (store.zoomed === figureKey) {
    return (
      <button type="button" className="study-figure-note dashed" onClick={() => store.zoom(null)}>
        图在左边放大着<u>收起</u>
      </button>
    );
  }
  if (role === "current" || open) {
    return (
      <div ref={opened}>
        <FigureView figure={figure} onZoom={() => store.zoom(figureKey)} onFold={role === "current" ? undefined : () => setOpen(false)} />
      </div>
    );
  }
  if (role === "wrong") {
    return (
      <button type="button" className="study-figure-note dashed" onClick={() => setOpen(true)}>
        这张图不对，已重画<u>展开看</u>
      </button>
    );
  }
  return (
    <button type="button" className="study-figure-note" onClick={() => setOpen(true)}>
      <FigureThumb figure={figure} />
      <span>
        {parsed.model.title}
        <br />
        <u>点开还能动</u>
      </span>
    </button>
  );
}

/** 放大：图盖住左边讲义，右边对话照常。 */
export function FigureOverlay({ store }: { store: FigureStore }) {
  useSyncExternalStore(store.subscribe, store.getVersion);
  const figure = store.peek(store.zoomed);
  if (!figure) return null;
  return (
    <div className="study-figure-overlay">
      <div className="study-figure-overlay-top">
        <button type="button" onClick={() => store.zoom(null)}>
          ‹ 收起，回到讲义
        </button>
      </div>
      <FigureView key={figure.key} figure={figure} big />
    </div>
  );
}
