import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { register } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

register(new URL("./helpers/ts-import-hooks.mjs", import.meta.url));

const { createStudyLibraryStore, StudyLibraryError } = await import("../electron/main/study-library.ts");

const PDF = new TextEncoder().encode("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n");

async function withStore(run) {
  const dir = await mkdtemp(join(tmpdir(), "study-library-"));
  try {
    await run(createStudyLibraryStore(dir), dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("导入后出现在书架上，原文件可以读回", async () => {
  await withStore(async (store, dir) => {
    const doc = await store.import({ fileName: "高数/第二章 导数.PDF", data: PDF.buffer, pageCount: 30 });
    assert.equal(doc.title, "第二章 导数");
    assert.equal(doc.pageCount, 30);
    assert.equal(doc.opened, false);
    assert.equal(doc.maxPageSeen, 0);
    const { documents } = await store.list();
    assert.deepEqual(documents.map((d) => d.id), [doc.id]);
    const { data } = await store.read(doc.id);
    assert.deepEqual(new Uint8Array(data), PDF);
    // 新开一个 store（相当于重启）也能读到。
    const reopened = createStudyLibraryStore(dir);
    assert.equal((await reopened.list()).documents[0].title, "第二章 导数");
  });
});

test("不是 PDF、空文件、页数不对都拒绝", async () => {
  await withStore(async (store) => {
    const bad = [
      { fileName: "a.pdf", data: new TextEncoder().encode("hello"), pageCount: 1 },
      { fileName: "a.pdf", data: new Uint8Array(), pageCount: 1 },
      { fileName: "a.pdf", data: PDF, pageCount: 0 },
      { fileName: "a.pdf", data: "not bytes", pageCount: 1 },
    ];
    for (const request of bad) {
      await assert.rejects(store.import(request), (error) => error instanceof StudyLibraryError && error.errorCode === "INVALID_ARGUMENT");
    }
    assert.deepEqual((await store.list()).documents, []);
  });
});

test("更新只收白名单字段，页码不超过总页数", async () => {
  await withStore(async (store) => {
    const doc = await store.import({ fileName: "a.pdf", data: PDF, pageCount: 10 });
    const next = await store.update(doc.id, {
      lastPage: 40,
      maxPageSeen: 7,
      opened: true,
      sessionId: "s-1",
      title: "改名",
      pageCount: 999,
      coverDataUrl: "javascript:alert(1)",
    });
    assert.equal(next.lastPage, 10);
    assert.equal(next.maxPageSeen, 7);
    assert.equal(next.opened, true);
    assert.equal(next.sessionId, "s-1");
    assert.equal(next.title, "a");
    assert.equal(next.pageCount, 10);
    assert.equal(next.coverDataUrl, undefined);
  });
});

test("书架按最近打开排序；并发更新不会互相覆盖", async () => {
  await withStore(async (store) => {
    const first = await store.import({ fileName: "一.pdf", data: PDF, pageCount: 5 });
    const second = await store.import({ fileName: "二.pdf", data: PDF, pageCount: 5 });
    await Promise.all([
      store.update(first.id, { lastOpenedAt: "2099-01-01T00:00:00.000Z" }),
      store.update(second.id, { lastPage: 4 }),
    ]);
    const { documents } = await store.list();
    assert.deepEqual(documents.map((d) => d.title), ["一", "二"]);
    assert.equal(documents[1].lastPage, 4);
  });
});

test("删除后书架和文件都没了；不存在的 id 按找不到处理", async () => {
  await withStore(async (store, dir) => {
    const doc = await store.import({ fileName: "a.pdf", data: PDF, pageCount: 1 });
    assert.equal((await store.remove(doc.id))?.id, doc.id);
    assert.deepEqual((await store.list()).documents, []);
    await assert.rejects(readFile(join(dir, "study", "documents", `${doc.id}.pdf`)), { code: "ENOENT" });
    assert.equal(await store.remove(doc.id), null);
    await assert.rejects(store.read(doc.id), (error) => error.errorCode === "NOT_FOUND");
    await assert.rejects(store.read("../../etc/passwd"), (error) => error.errorCode === "NOT_FOUND");
  });
});

test("书架列表损坏时从空开始，不影响导入", async () => {
  await withStore(async (_store, dir) => {
    await mkdir(join(dir, "study"), { recursive: true });
    await writeFile(join(dir, "study", "library.json"), "{not json");
    const warnings = [];
    const store = createStudyLibraryStore(dir, { warn: (message) => warnings.push(message) });
    assert.deepEqual((await store.list()).documents, []);
    assert.equal(warnings.length, 1);
    await store.import({ fileName: "a.pdf", data: PDF, pageCount: 1 });
    assert.equal((await store.list()).documents.length, 1);
    // 坏掉的原列表挪到一边留着，没有被新列表覆盖掉。
    const kept = (await readdir(join(dir, "study"))).filter((name) => name.startsWith("library.corrupt-"));
    assert.equal(kept.length, 1);
    assert.equal(await readFile(join(dir, "study", kept[0]), "utf8"), "{not json");
  });
});
