import {
  IPC,
  type StudyDocument,
  type StudyDocumentPatch,
  type StudyFigureSaveRequest,
  type StudyFigureStates,
  type StudyImportRequest,
  type StudyLibrary,
} from "@pi-desktop/shared";
import { invoke } from "../../lib/api";

/** 讲义书架的 IPC；讲义字节经网页桥时按 base64 编码（web-bridge-codec）。 */
export const studyApi = {
  list: () => invoke<StudyLibrary>(IPC.invoke.studyLibraryList),
  importDocument: (request: StudyImportRequest) =>
    invoke<StudyDocument>(IPC.invoke.studyDocumentImport, request),
  read: (id: string) => invoke<{ id: string; data: Uint8Array }>(IPC.invoke.studyDocumentRead, id),
  update: (id: string, patch: StudyDocumentPatch) =>
    invoke<StudyDocument>(IPC.invoke.studyDocumentUpdate, { id, patch }),
  figures: (id: string) => invoke<StudyFigureStates>(IPC.invoke.studyFiguresRead, id),
  saveFigure: (request: StudyFigureSaveRequest) => invoke<{ saved: boolean }>(IPC.invoke.studyFigureSave, request),
  remove: (id: string) => invoke<{ removed: StudyDocument | null }>(IPC.invoke.studyDocumentDelete, id),
};
