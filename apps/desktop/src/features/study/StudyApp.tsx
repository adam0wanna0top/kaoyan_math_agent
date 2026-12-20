/**
 * 「上岸」第一版“圈了能问”的入口：书架和讲义页两个界面。
 * 界面和交互按产品文档 ui-design 与原型 design/prototype.html。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { StudyDocument } from "@pi-desktop/shared";
import { api } from "../../lib/api";
import { Bookshelf, type ImportingCard } from "./Bookshelf";
import { ReaderScreen } from "./ReaderScreen";
import { closePdf, loadPdf, pdfLoadFailureReason, renderCover } from "./pdf";
import { studyApi } from "./study-api";
import { StudyDialog, type StudyDialogSpec } from "./StudyDialog";
import "./study.css";

export function StudyApp() {
  const [documents, setDocuments] = useState<StudyDocument[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [importing, setImporting] = useState<ImportingCard | null>(null);
  const [dialog, setDialog] = useState<StudyDialogSpec | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2200);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const library = await studyApi.list();
      setDocuments(library.documents);
    } catch (error) {
      console.error("[study] 读书架失败", error);
      setDocuments([]);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const replaceDocument = useCallback((next: StudyDocument) => {
    setDocuments((current) => (current ?? []).map((doc) => (doc.id === next.id ? next : doc)));
  }, []);

  const importFile = useCallback(
    async (file: File) => {
      const fileName = file.name || "讲义.pdf";
      setImporting({ fileName, done: 0, total: 0 });
      const fail = () => {
        setImporting(null);
        setDialog({
          title: `“${fileName}”打不开`,
          body: "这个文件可能已经损坏，或者设置了密码。可以换一份试试；如果是 Word、PPT，先在电脑上导出成 PDF 再导入。",
          actions: [{ label: "知道了", kind: "primary" }],
        });
      };
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        let pdf;
        try {
          pdf = await loadPdf(bytes);
        } catch (error) {
          console.warn("[study] PDF 打不开", pdfLoadFailureReason(error), error);
          fail();
          return;
        }
        const total = pdf.numPages;
        setImporting({ fileName, done: 0, total });
        // 逐页读一遍：既是导入进度，也提前发现读不出的页面。
        for (let page = 1; page <= total; page += 1) {
          await pdf.getPage(page);
          if (page === total || page % 4 === 0) setImporting({ fileName, done: page, total });
        }
        const coverDataUrl = await renderCover(pdf).catch(() => undefined);
        closePdf(pdf);
        const document = await studyApi.importDocument({ fileName, data: bytes, pageCount: total, coverDataUrl });
        setDocuments((current) => [document, ...(current ?? [])]);
        setImporting(null);
        // 导入完直接打开，学生导完就能开始圈。
        setOpenId(document.id);
      } catch (error) {
        console.error("[study] 导入失败", error);
        fail();
      }
    },
    [],
  );

  const deleteDocument = useCallback(
    (doc: StudyDocument) => {
      setDialog({
        title: `删除“${doc.title}”？`,
        body: "讲义和这份讲义里和老师的对话会一起删掉，删了找不回来。",
        actions: [
          { label: "取消", kind: "secondary" },
          {
            label: "删除",
            kind: "danger",
            onSelect: async () => {
              try {
                if (doc.sessionId) {
                  await api.deleteSession(doc.sessionId).catch((error: unknown) => {
                    console.warn("[study] 删除对话失败", error);
                  });
                }
                await studyApi.remove(doc.id);
                setDocuments((current) => (current ?? []).filter((item) => item.id !== doc.id));
                showToast("已删除");
              } catch (error) {
                console.error("[study] 删除讲义失败", error);
                showToast("删除失败，请再试一次");
              }
            },
          },
        ],
      });
    },
    [showToast],
  );

  const openDocument = documents?.find((doc) => doc.id === openId) ?? null;

  return (
    <div className="study-app">
      {openDocument ? (
        <ReaderScreen
          key={openDocument.id}
          document={openDocument}
          onDocumentChange={replaceDocument}
          onBack={() => {
            setOpenId(null);
            void refresh();
          }}
          onOpenFailed={() => {
            setOpenId(null);
            setDialog({
              title: `“${openDocument.title}”打不开`,
              body: "这份讲义的文件读不出来了。可以删掉后重新导入。",
              actions: [{ label: "知道了", kind: "primary" }],
            });
          }}
        />
      ) : (
        <Bookshelf
          documents={documents}
          importing={importing}
          onImport={(file) => void importFile(file)}
          onOpen={(doc) => setOpenId(doc.id)}
          onDelete={deleteDocument}
        />
      )}
      {dialog ? <StudyDialog spec={dialog} onClose={() => setDialog(null)} /> : null}
      <div className={`study-toast${toast ? " on" : ""}`} role="status">
        {toast}
      </div>
    </div>
  );
}
