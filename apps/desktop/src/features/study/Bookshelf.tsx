import { useRef, useState } from "react";
import type { StudyDocument } from "@pi-desktop/shared";
import { useAppStore } from "../../stores/app-store";
import { IconGear, IconPlus, ShelfIllustration } from "./study-icons";

export type ImportingCard = { fileName: string; done: number; total: number };

const LONG_PRESS_MS = 500;

function relativeDay(iso: string): string {
  const then = new Date(iso);
  const now = new Date();
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(then)) / 86_400_000);
  if (days <= 0) return "今天";
  if (days === 1) return "昨天";
  if (days === 2) return "前天";
  if (days < 7) return `${days} 天前`;
  return `${then.getMonth() + 1} 月 ${then.getDate()} 日`;
}

function metaLine(doc: StudyDocument): string {
  if (!doc.opened) return "还没开始看";
  if (doc.maxPageSeen >= doc.pageCount) return `已看完 · ${relativeDay(doc.lastOpenedAt)}`;
  return `看到第 ${doc.lastPage} 页 · ${relativeDay(doc.lastOpenedAt)}`;
}

type Props = {
  documents: StudyDocument[] | null;
  importing: ImportingCard | null;
  onImport: (file: File) => void;
  onOpen: (doc: StudyDocument) => void;
  onDelete: (doc: StudyDocument) => void;
};

export function Bookshelf({ documents, importing, onImport, onOpen, onDelete }: Props) {
  const openSettings = useAppStore((s) => s.openSettings);
  const fileInput = useRef<HTMLInputElement>(null);
  const [menu, setMenu] = useState<{ doc: StudyDocument; x: number; y: number } | null>(null);
  const press = useRef<{ timer: number; fired: boolean } | null>(null);
  const empty = documents !== null && documents.length === 0 && !importing;

  const pickFile = () => fileInput.current?.click();

  const startPress = (doc: StudyDocument, event: React.PointerEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const state = {
      fired: false,
      timer: window.setTimeout(() => {
        state.fired = true;
        setMenu({ doc, x: rect.left + 12, y: rect.top + rect.width * 0.6 });
      }, LONG_PRESS_MS),
    };
    press.current = state;
  };
  const cancelPress = () => {
    if (press.current) window.clearTimeout(press.current.timer);
  };

  return (
    <section className="study-shelf" onClick={() => setMenu(null)}>
      <header className="study-shelf-top">
        <div className="study-brand">
          <span className="study-logo">岸</span>上岸
        </div>
        <div className="study-spacer" />
        <button type="button" className="study-icon-btn" aria-label="设置" onClick={() => openSettings()}>
          <IconGear />
        </button>
        {!empty ? (
          <button type="button" className="study-btn primary" onClick={pickFile}>
            <IconPlus />
            导入 PDF
          </button>
        ) : null}
        {/* 第三版在这里放“拍照提问”。 */}
      </header>

      {empty ? (
        <div className="study-shelf-empty">
          <ShelfIllustration />
          <h3>书架还是空的</h3>
          <p>
            把讲义 PDF 导进来，
            <br />
            看到不懂的地方，圈出来问老师。
          </p>
          <button type="button" className="study-btn primary large" onClick={pickFile}>
            <IconPlus />
            导入 PDF
          </button>
          <div className="study-hint">从 iPad 的“文件”里选。Word、PPT 请先导出成 PDF。</div>
        </div>
      ) : (
        <div className="study-shelf-body">
          <h2>最近看过</h2>
          <div className="study-grid">
            {importing ? (
              <div className="study-card importing" aria-busy="true">
                <div className="study-cover">
                  <span>正在导入…</span>
                  <div className="study-bar">
                    <i style={{ width: importing.total ? `${(importing.done / importing.total) * 100}%` : "8%" }} />
                  </div>
                  <span className="study-cover-sub">
                    {importing.total ? `读取页面 ${importing.done} / ${importing.total}` : "读取文件"}
                  </span>
                </div>
                <div className="study-card-title">{importing.fileName.replace(/\.pdf$/i, "")}</div>
              </div>
            ) : null}
            {(documents ?? []).map((doc) => (
              <button
                key={doc.id}
                type="button"
                className="study-card"
                onPointerDown={(event) => startPress(doc, event)}
                onPointerUp={cancelPress}
                onPointerLeave={cancelPress}
                onPointerCancel={cancelPress}
                onContextMenu={(event) => event.preventDefault()}
                onClick={(event) => {
                  event.stopPropagation();
                  if (press.current?.fired) return;
                  onOpen(doc);
                }}
              >
                <div className="study-cover">
                  {doc.coverDataUrl ? <img src={doc.coverDataUrl} alt="" draggable={false} /> : null}
                  <div className="study-progress">
                    <i style={{ width: `${Math.min(100, (doc.maxPageSeen / Math.max(1, doc.pageCount)) * 100)}%` }} />
                  </div>
                </div>
                <div className="study-card-title">{doc.title}</div>
                <div className="study-card-meta">{metaLine(doc)}</div>
              </button>
            ))}
          </div>
        </div>
      )}

      {menu ? (
        <div
          className="study-menu"
          style={{ left: menu.x, top: menu.y }}
          onClick={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            className="danger"
            onClick={() => {
              const target = menu.doc;
              setMenu(null);
              onDelete(target);
            }}
          >
            删除这份讲义
          </button>
        </div>
      ) : null}

      <input
        ref={fileInput}
        type="file"
        accept="application/pdf,.pdf"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) onImport(file);
        }}
      />
    </section>
  );
}
