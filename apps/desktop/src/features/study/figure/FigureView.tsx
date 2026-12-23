/** 一张能动手的图：画布、图下面的数值、快捷按钮和滑条。内嵌和放大用同一个组件。 */
import { type PointerEvent as ReactPointerEvent, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { IconExpand, IconReset } from "../study-icons";
import { dragTo, type Grab, grabAt, setParam, stiffDrags } from "./drag";
import type { LiveFigure } from "./figure-store";
import { MathText } from "./MathText";
import { paintScene } from "./paint";
import { isAt, paramText, readoutLines } from "./readouts";
import { renderFigure } from "./render";
import type { FigureModel } from "./types";

type Props = {
  figure: LiveFigure;
  big?: boolean;
  onZoom?: () => void;
  /** 展开的旧图：可以再收成小图。 */
  onFold?: () => void;
};

function hintText(model: FigureModel): string {
  const points = model.items.some((item) => item.type === "point" && item.drag);
  if (model.kind === "space") return points ? "拖圆点；拖别处是转图" : "手指拖着转";
  const lines = model.items.some((item) => item.type !== "point" && "drag" in item && item.drag);
  if (lines) return points ? "拖线或圆点" : "拖这条线";
  if (points) return "拖圆点";
  return model.params.some((p) => p.slider) ? "拖下面的滑条" : "";
}

let fontsReady: Promise<unknown> | null = null;
function loadFonts(): Promise<unknown> {
  // 画布不会自己等网页字体：先叫浏览器把公式字体取回来。
  fontsReady ??= Promise.all(["italic 16px KaTeX_Math", "16px KaTeX_Main"].map((font) => document.fonts.load(font))).catch(() => undefined);
  return fontsReady;
}

export function FigureView({ figure, big = false, onZoom, onFold }: Props) {
  useSyncExternalStore(figure.subscribe, figure.getVersion);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const grab = useRef<{ id: number; grab: Grab; moved: boolean; x: number; y: number } | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [, setFonts] = useState(false);
  const { model, state } = figure;

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const measure = () => setSize((old) => (old.w === canvas.clientWidth && old.h === canvas.clientHeight ? old : { w: canvas.clientWidth, h: canvas.clientHeight }));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    let live = true;
    void loadFonts().then(() => live && setFonts(true));
    return () => {
      live = false;
    };
  }, []);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (canvas && size.w && size.h) paintScene(canvas, renderFigure(model, state, size, figure.dragging), size.w, size.h, Math.min(3, window.devicePixelRatio || 1));
  });

  // 手指落在能动的东西上才接管；别处的拖动留给对话去滑。按下那一刻就定好归谁。
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onTouchStart = (event: TouchEvent) => {
      const touch = event.touches[0];
      const box = canvas.getBoundingClientRect();
      const now = { w: canvas.clientWidth, h: canvas.clientHeight };
      if (event.touches.length > 1 ? !!grab.current : grabAt(model, figure.state, now, touch.clientX - box.left, touch.clientY - box.top)) event.preventDefault();
    };
    canvas.addEventListener("touchstart", onTouchStart, { passive: false });
    return () => canvas.removeEventListener("touchstart", onTouchStart);
  }, [figure, model]);

  const at = (event: ReactPointerEvent<HTMLCanvasElement>): [number, number] => {
    const box = event.currentTarget.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  };
  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (grab.current || event.button > 0) return;
    const [x, y] = at(event);
    const found = grabAt(model, figure.state, size, x, y);
    if (!found) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    grab.current = { id: event.pointerId, grab: found, moved: false, x, y };
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const held = grab.current;
    if (!held || held.id !== event.pointerId) return;
    const [x, y] = at(event);
    if (!held.moved) {
      if (Math.hypot(x - held.x, y - held.y) < 3) return;
      // 真的拖动了才算动过图，手指碰一下不算。
      held.moved = true;
      figure.touch();
      if (held.grab.what === "item") figure.setDragging(held.grab.drag.join());
    }
    const next = dragTo(model, figure.state, size, held.grab, x, y);
    figure.set(next.state);
    if (next.edge !== !!figure.edge) figure.setEdge(next.edge ? held.grab : null);
  };
  const onPointerEnd = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const held = grab.current;
    if (!held || held.id !== event.pointerId) return;
    grab.current = null;
    if (figure.dragging) figure.setDragging(null);
    if (held.moved) figure.save();
    else if (event.type === "pointerup" && held.grab.what === "turn" && held.grab.stiff) figure.ease(size);
  };

  const [stiff] = size.w ? stiffDrags(model, state, size).values() : [];
  const ease = figure.edge ? "到边了，转一下再拖" : stiff ? `换个角度再拖${stiff.label ? ` ${stiff.label}` : "圆点"}` : "";
  const hint = hintText(model);
  const sliders = model.params.filter((p) => p.slider);
  const lines = readoutLines(model, state);
  return (
    <div className={`study-figure${big ? " big" : ""}${model.kind === "space" ? " solid" : ""}`}>
      <div className="study-figure-head">
        {ease ? (
          <button type="button" className="study-figure-ease" onClick={() => figure.ease(size)}>
            {ease}
          </button>
        ) : hint ? (
          <span className={`study-figure-hint${figure.touched ? " off" : ""}`}>{hint}</span>
        ) : null}
        <span className="study-figure-tools">
          {figure.atHome ? null : (
            <button type="button" onClick={() => figure.reset()}>
              <IconReset />
              复位
            </button>
          )}
          {onZoom ? (
            <button type="button" onClick={onZoom}>
              <IconExpand />
              放大
            </button>
          ) : null}
          {onFold ? (
            <button type="button" onClick={onFold}>
              收小
            </button>
          ) : null}
        </span>
      </div>
      <canvas
        ref={canvasRef}
        className="study-figure-stage"
        role="img"
        aria-label={model.title}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
      />
      {lines.length || model.spots.length || sliders.length ? (
        <div className="study-figure-under">
          {lines.length ? (
            <div className={`study-figure-reads${lines.length > 3 ? " two" : ""}`}>
              {lines.map((line, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: 行数固定，按位置对应
                <div key={i} className={line.color ? `c-${line.color}` : undefined}>
                  {line.text ? <MathText text={line.text} /> : "\u00A0"}
                </div>
              ))}
            </div>
          ) : null}
          {model.spots.length ? (
            <div className="study-figure-spots">
              {model.spots.map((spot) => (
                <button key={spot.label} type="button" className={isAt(model, state, spot) ? "at" : undefined} onClick={() => figure.goSpot(spot)}>
                  <MathText text={spot.label} />
                </button>
              ))}
            </div>
          ) : null}
          {sliders.length ? (
            <div className="study-figure-sliders">
              {sliders.map((param) => (
                <label key={param.name}>
                  <output>
                    <MathText text={`${param.label} = ${paramText(param, state.params[param.name])}`} />
                  </output>
                  <input
                    type="range"
                    min={param.min}
                    max={param.max}
                    step="any"
                    value={state.params[param.name]}
                    aria-label={param.label}
                    onChange={(event) => {
                      figure.touch();
                      figure.set({ ...figure.state, params: { ...figure.state.params, [param.name]: setParam(param, Number(event.target.value)) } });
                    }}
                  />
                </label>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** 旧图缩成的小图：照着它停下的样子画，不能直接拖。 */
export function FigureThumb({ figure }: { figure: LiveFigure }) {
  useSyncExternalStore(figure.subscribe, figure.getVersion);
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    if (ref.current) paintScene(ref.current, renderFigure(figure.model, figure.state, { w: 420, h: 242 }), 420, 242, 1);
  });
  return <canvas ref={ref} className="study-figure-thumb" aria-hidden />;
}
