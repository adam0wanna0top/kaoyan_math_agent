/**
 * 「上岸」讲义书架的存储（iPad 第一版“圈了能问”）。
 *
 * 学生导入的 PDF 和书架列表存在数据目录的 `study/` 下：
 *
 *   study/library.json        书架列表（StudyDocument[]）
 *   study/documents/<id>.pdf  讲义原文件
 *
 * 只有这里读写这些文件；渲染进程经 IPC 拿到的是字节和列表，拿不到路径。
 * 和讲义关联的会话由渲染进程按会话 id 自己删，这里只负责讲义本身。
 */
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  StudyDocument,
  StudyDocumentPatch,
  StudyImportRequest,
  StudyLibrary,
} from "@pi-desktop/shared";

/** 单份讲义的大小上限。 */
export const STUDY_DOCUMENT_MAX_BYTES = 200 * 1024 * 1024;
const COVER_MAX_CHARS = 2 * 1024 * 1024;
const TITLE_MAX_CHARS = 200;
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export class StudyLibraryError extends Error {
  readonly errorCode: "INVALID_ARGUMENT" | "NOT_FOUND";

  constructor(message: string, errorCode: "INVALID_ARGUMENT" | "NOT_FOUND") {
    super(message);
    this.errorCode = errorCode;
  }
}

function bytesOf(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return null;
}

function isPdf(bytes: Uint8Array): boolean {
  // `%PDF-` 可能前面带少量垃圾字节，规范允许出现在前 1024 字节内。
  const head = Buffer.from(bytes.subarray(0, 1024)).toString("latin1");
  return head.includes("%PDF-");
}

function titleFromFileName(fileName: string): string {
  const base = fileName.split(/[/\\]/).pop() ?? fileName;
  const title = base.replace(/\.pdf$/i, "").trim();
  return (title || "未命名讲义").slice(0, TITLE_MAX_CHARS);
}

function positiveInt(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
}

function validCover(value: unknown): string | undefined {
  return typeof value === "string" && value.startsWith("data:image/") && value.length <= COVER_MAX_CHARS
    ? value
    : undefined;
}

function sanitizePatch(patch: unknown, pageCount: number): StudyDocumentPatch {
  if (!patch || typeof patch !== "object") throw new StudyLibraryError("讲义更新内容无效", "INVALID_ARGUMENT");
  const input = patch as Record<string, unknown>;
  const next: StudyDocumentPatch = {};
  const lastPage = positiveInt(input.lastPage);
  if (lastPage !== null) next.lastPage = Math.min(lastPage, pageCount);
  const maxPageSeen = positiveInt(input.maxPageSeen);
  if (maxPageSeen !== null) next.maxPageSeen = Math.min(maxPageSeen, pageCount);
  if (typeof input.lastOpenedAt === "string" && !Number.isNaN(Date.parse(input.lastOpenedAt))) {
    next.lastOpenedAt = new Date(input.lastOpenedAt).toISOString();
  }
  if (typeof input.opened === "boolean") next.opened = input.opened;
  if (typeof input.sessionId === "string" && input.sessionId.length > 0 && input.sessionId.length <= 200) {
    next.sessionId = input.sessionId;
  }
  const cover = validCover(input.coverDataUrl);
  if (cover) next.coverDataUrl = cover;
  return next;
}

function parseLibrary(text: string): StudyDocument[] {
  const parsed = JSON.parse(text) as { documents?: unknown };
  if (!Array.isArray(parsed.documents)) return [];
  return parsed.documents.filter(
    (doc): doc is StudyDocument =>
      !!doc &&
      typeof doc === "object" &&
      typeof (doc as StudyDocument).id === "string" &&
      ID_RE.test((doc as StudyDocument).id) &&
      typeof (doc as StudyDocument).title === "string",
  );
}

export type StudyLibraryStore = ReturnType<typeof createStudyLibraryStore>;

export function createStudyLibraryStore(dataDir: string, logger?: { warn: (message: string) => void }) {
  const root = join(dataDir, "study");
  const documentsDir = join(root, "documents");
  const libraryPath = join(root, "library.json");
  let cache: StudyDocument[] | null = null;
  // 所有改动串行执行，避免两次更新同时读旧列表、后写的覆盖先写的。
  let chain: Promise<unknown> = Promise.resolve();

  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const run = chain.then(task, task);
    chain = run.catch(() => undefined);
    return run;
  };

  async function load(): Promise<StudyDocument[]> {
    if (cache) return cache;
    try {
      cache = parseLibrary(await readFile(libraryPath, "utf8"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        // 列表坏了不能让书架打不开：把坏文件挪到一边留着排查，从空列表开始。
        // 讲义 PDF 本身还在 documents/ 下，不受影响。
        const aside = join(root, `library.corrupt-${Date.now()}.json`);
        await rename(libraryPath, aside).catch(() => undefined);
        logger?.warn(`study library unreadable, moved to ${aside}, starting empty: ${String(error)}`);
      }
      cache = [];
    }
    return cache;
  }

  async function save(documents: StudyDocument[]): Promise<void> {
    await mkdir(root, { recursive: true });
    const temp = `${libraryPath}.${process.pid}.tmp`;
    await writeFile(temp, JSON.stringify({ documents }, null, 2));
    await rename(temp, libraryPath);
    cache = documents;
  }

  function documentPath(id: string): string {
    if (!ID_RE.test(id)) throw new StudyLibraryError("讲义 id 无效", "INVALID_ARGUMENT");
    return join(documentsDir, `${id}.pdf`);
  }

  function sorted(documents: StudyDocument[]): StudyDocument[] {
    return [...documents].sort((a, b) => b.lastOpenedAt.localeCompare(a.lastOpenedAt));
  }

  return {
    async list(): Promise<StudyLibrary> {
      return { documents: sorted(await load()) };
    },

    import(request: StudyImportRequest): Promise<StudyDocument> {
      return serial(async () => {
        const bytes = bytesOf(request?.data);
        if (!bytes || bytes.byteLength === 0) throw new StudyLibraryError("文件是空的", "INVALID_ARGUMENT");
        if (bytes.byteLength > STUDY_DOCUMENT_MAX_BYTES) {
          throw new StudyLibraryError("文件太大，超过 200 MB", "INVALID_ARGUMENT");
        }
        if (!isPdf(bytes)) throw new StudyLibraryError("不是 PDF 文件", "INVALID_ARGUMENT");
        const pageCount = positiveInt(request.pageCount);
        if (pageCount === null) throw new StudyLibraryError("页数无效", "INVALID_ARGUMENT");
        const fileName = typeof request.fileName === "string" ? request.fileName.slice(0, 400) : "讲义.pdf";
        const id = randomUUID();
        await mkdir(documentsDir, { recursive: true });
        await writeFile(documentPath(id), bytes);
        const now = new Date().toISOString();
        const document: StudyDocument = {
          id,
          title: titleFromFileName(fileName),
          fileName,
          pageCount,
          size: bytes.byteLength,
          lastPage: 1,
          maxPageSeen: 0,
          importedAt: now,
          lastOpenedAt: now,
          opened: false,
          coverDataUrl: validCover(request.coverDataUrl),
        };
        try {
          await save([document, ...(await load())]);
        } catch (error) {
          await rm(documentPath(id), { force: true });
          throw error;
        }
        return document;
      });
    },

    async read(id: string): Promise<{ id: string; data: Buffer }> {
      const documents = await load();
      if (!documents.some((doc) => doc.id === id)) throw new StudyLibraryError("讲义不存在", "NOT_FOUND");
      return { id, data: await readFile(documentPath(id)) };
    },

    update(id: string, patch: unknown): Promise<StudyDocument> {
      return serial(async () => {
        const documents = await load();
        const index = documents.findIndex((doc) => doc.id === id);
        if (index < 0) throw new StudyLibraryError("讲义不存在", "NOT_FOUND");
        const current = documents[index];
        const next = { ...current, ...sanitizePatch(patch, current.pageCount) };
        const updated = [...documents];
        updated[index] = next;
        await save(updated);
        return next;
      });
    },

    remove(id: string): Promise<StudyDocument | null> {
      return serial(async () => {
        const documents = await load();
        const target = documents.find((doc) => doc.id === id);
        if (!target) return null;
        await save(documents.filter((doc) => doc.id !== id));
        await rm(documentPath(id), { force: true });
        return target;
      });
    },
  };
}
