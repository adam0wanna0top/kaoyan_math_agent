/**
 * 「上岸」第一版的讲义书架（iPad 上的“圈了能问”）。
 *
 * 一份讲义是学生导入的一份 PDF，对应一个和老师的对话（一个会话）。
 * 讲义文件和书架列表由主进程存在数据目录的 `study/` 下。
 */

export type StudyDocument = {
  id: string;
  /** 显示用标题：文件名去掉 `.pdf`。 */
  title: string;
  /** 导入时的原文件名。 */
  fileName: string;
  pageCount: number;
  /** 文件字节数。 */
  size: number;
  /** 上次看到第几页，从 1 开始。 */
  lastPage: number;
  /** 看到过的最大页码，用来判断“已看完”。 */
  maxPageSeen: number;
  importedAt: string;
  /** 最近一次打开的时间，书架按它倒序排；没打开过时等于导入时间。 */
  lastOpenedAt: string;
  /** 这份讲义第一次打开时没看过任何一页。 */
  opened: boolean;
  /** 和老师的对话（会话 id）；第一次提问时才创建。 */
  sessionId?: string;
  /** 第一页的缩略图（data URL），可能缺失。 */
  coverDataUrl?: string;
};

export type StudyImportRequest = {
  fileName: string;
  /** PDF 的原始字节；经网页桥时按 `web-bridge-codec` 编码。 */
  data: Uint8Array | ArrayBuffer;
  pageCount: number;
  coverDataUrl?: string;
};

/** 允许渲染进程改的字段。 */
export type StudyDocumentPatch = Partial<
  Pick<StudyDocument, "lastPage" | "maxPageSeen" | "lastOpenedAt" | "opened" | "sessionId" | "coverDataUrl">
>;

export type StudyDocumentUpdateRequest = {
  id: string;
  patch: StudyDocumentPatch;
};

export type StudyLibrary = {
  documents: StudyDocument[];
};

export type StudyDocumentContent = {
  id: string;
  data: Uint8Array;
};
