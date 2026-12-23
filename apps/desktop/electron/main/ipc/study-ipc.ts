import { IPC } from "@pi-desktop/shared";
import type { StudyImportRequest } from "@pi-desktop/shared";
import { createStudyFigureStore } from "../study-figures";
import { createStudyLibraryStore } from "../study-library";
import type { IpcRegistrar } from "./types";

export type StudyIpcDependencies = {
  registrar: IpcRegistrar;
  dataDir: string;
  logger?: { warn: (message: string) => void };
};

/**
 * 「上岸」讲义书架的 IPC（iPad 第一版）。讲义文件只经这几个通道进出，
 * 渲染进程拿到的是字节和列表，不是数据目录里的路径。
 */
export function registerStudyIpc({ registrar, dataDir, logger }: StudyIpcDependencies): void {
  const store = createStudyLibraryStore(dataDir, logger);
  const figures = createStudyFigureStore(dataDir, logger);
  registrar.handle(IPC.invoke.studyLibraryList, () => store.list());
  registrar.handle(IPC.invoke.studyDocumentImport, (request: StudyImportRequest) => store.import(request));
  registrar.handle(IPC.invoke.studyDocumentRead, (id: string) => store.read(String(id)));
  registrar.handle(IPC.invoke.studyDocumentUpdate, (request: { id?: unknown; patch?: unknown }) =>
    store.update(String(request?.id ?? ""), request?.patch),
  );
  registrar.handle(IPC.invoke.studyDocumentDelete, async (id: string) => {
    const removed = await store.remove(String(id));
    if (removed) await figures.remove(removed.id);
    return { removed };
  });
  registrar.handle(IPC.invoke.studyFiguresRead, (id: string) => figures.read(String(id)));
  registrar.handle(IPC.invoke.studyFigureSave, async (request: { id?: unknown; key?: unknown; state?: unknown }) => {
    const id = String(request?.id ?? "");
    // 讲义已经删掉时不再写，免得留下没人要的文件。
    if (!(await store.list()).documents.some((doc) => doc.id === id)) return { saved: false };
    await figures.save(id, request?.key, request?.state);
    return { saved: true };
  });
}
