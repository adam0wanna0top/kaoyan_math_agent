/**
 * 讲义页：左边讲义（约 58%），右边和老师的对话（约 42%），宽度固定。
 * 圈、快捷问题、打字问在这里汇合成一次提问。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { StudyDocument } from "@pi-desktop/shared";
import { ChatPane, type ComposerChip } from "./ChatPane";
import { PdfPane, type Circle } from "./PdfPane";
import { closePdf, extractText, loadPdf, renderPageImage, renderRegionImages, type StudyPdf } from "./pdf";
import { FigureOverlay } from "./figure/FigureCard";
import { describeFigure } from "./figure/readouts";
import { useFigureStore } from "./figure/useFigureStore";
import { studyApi } from "./study-api";
import { IconBack } from "./study-icons";
import { useTutorChat } from "./useTutorChat";

type Props = {
  document: StudyDocument;
  onDocumentChange: (doc: StudyDocument) => void;
  onBack: () => void;
  onOpenFailed: () => void;
};

const SAVE_PAGE_AFTER_MS = 800;

export function ReaderScreen({ document, onDocumentChange, onBack, onOpenFailed }: Props) {
  const [pdf, setPdf] = useState<StudyPdf | null>(null);
  const [page, setPage] = useState(document.lastPage || 1);
  const [circle, setCircle] = useState<Circle | null>(null);
  const [pageChip, setPageChip] = useState(true);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const chat = useTutorChat(document, onDocumentChange);
  const { store: figures, ready: figuresReady } = useFigureStore(document.id);
  const docRef = useRef(document);
  docRef.current = document;

  // 打开讲义：读文件、记下打开时间。
  useEffect(() => {
    let cancelled = false;
    let loaded: StudyPdf | null = null;
    void (async () => {
      try {
        const content = await studyApi.read(document.id);
        loaded = await loadPdf(content.data);
        if (cancelled) {
          closePdf(loaded);
          return;
        }
        setPdf(loaded);
      } catch (error) {
        console.error("[study] 打开讲义失败", error);
        if (!cancelled) onOpenFailed();
      }
    })();
    void studyApi
      .update(document.id, { opened: true, lastOpenedAt: new Date().toISOString() })
      .then(onDocumentChange)
      .catch((error: unknown) => console.warn("[study] 记录打开时间失败", error));
    return () => {
      cancelled = true;
      if (loaded) closePdf(loaded);
    };
    // 只在换讲义时执行。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [document.id]);

  // 记住看到哪一页（停下一会儿再存）。
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const current = docRef.current;
      const maxPageSeen = Math.max(current.maxPageSeen, page);
      if (current.lastPage === page && current.maxPageSeen === maxPageSeen) return;
      void studyApi
        .update(current.id, { lastPage: page, maxPageSeen })
        .then(onDocumentChange)
        .catch((error: unknown) => console.warn("[study] 记录页码失败", error));
    }, SAVE_PAGE_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [page, onDocumentChange]);

  const title = document.title;

  /** 学生动过的图，这次提问带上；带过一次就放下，再动才再带。 */
  const takeFigure = useCallback(() => {
    const figure = figures.peek(figures.carried);
    figures.carry(null);
    return figure ? { figure: describeFigure(figure.model, figure.state) } : {};
  }, [figures]);

  const askAboutCircle = useCallback(
    (text: string, target: Circle) => {
      if (!pdf) return;
      chat.ask({
        text,
        display: { kind: "circle", page: target.page },
        ...takeFigure(),
        prepare: async () => {
          const [images, texts] = await Promise.all([
            renderRegionImages(pdf, target.page, target.rect),
            extractText(pdf, target.page, target.rect),
          ]);
          return {
            context: {
              kind: "circle",
              page: target.page,
              title,
              regionText: texts.region,
              pageText: texts.page,
            },
            images: { crop: images.crop, page: images.page, snipDataUrl: images.cropDataUrl },
          };
        },
      });
      // 问出去以后，圈变成虚线框，表示“这是正在问的地方”。
      setCircle({ ...target, asked: true });
    },
    [chat, pdf, takeFigure, title],
  );

  const sendTyped = useCallback(
    (text: string) => {
      if (circle && !circle.asked) {
        askAboutCircle(text, circle);
      } else if (pageChip && pdf) {
        const target = page;
        chat.ask({
          text,
          display: { kind: "page", page: target },
          ...takeFigure(),
          prepare: async () => {
            const [image, texts] = await Promise.all([
              renderPageImage(pdf, target),
              extractText(pdf, target),
            ]);
            return {
              context: { kind: "page", page: target, title, pageText: texts.page },
              images: { page: image },
            };
          },
        });
      } else {
        chat.ask({
          text,
          display: { kind: "none" },
          ...takeFigure(),
          prepare: async () => ({ context: { kind: "none", title } }),
        });
      }
      setPageChip(true);
    },
    [askAboutCircle, chat, circle, page, pageChip, pdf, takeFigure, title],
  );

  const chip: ComposerChip | null =
    circle && !circle.asked
      ? { type: "circle", page: circle.page }
      : pageChip && pdf
        ? { type: "page", page }
        : null;

  return (
    <section className="study-reader">
      <header className="study-reader-top">
        <div className="study-reader-left">
          <button type="button" className="study-back" onClick={onBack}>
            <IconBack />
            书架
          </button>
          <div className="study-doc-title">{title}</div>
        </div>
        <div className="study-reader-right">
          <div className="study-teacher-head">
            <span className="study-avatar">师</span>老师
          </div>
          {/* 第二版在这里放“老师出声 / 静音”和语音模式开关。 */}
        </div>
      </header>
      <div className="study-split">
        <PdfPane
          pdf={pdf}
          pageCount={document.pageCount}
          initialPage={document.lastPage || 1}
          onPageChange={setPage}
          circle={circle}
          onCircle={setCircle}
          onQuickQuestion={(text) => circle && askAboutCircle(text, circle)}
          onTypeInstead={() => composerRef.current?.focus()}
        />
        <FigureOverlay store={figures} />
        <ChatPane
          chat={chat}
          figures={figures}
          figuresReady={figuresReady}
          chip={chip}
          composerRef={composerRef}
          onClearChip={() => {
            if (circle && !circle.asked) setCircle(null);
            else setPageChip(false);
          }}
          onSend={sendTyped}
          onReply={(text) => chat.ask({ text, display: { kind: "plain" }, ...takeFigure() })}
        />
      </div>
    </section>
  );
}
