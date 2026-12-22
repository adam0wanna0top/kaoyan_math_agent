/**
 * 「活的图」停在哪：学生把每张图拖到的参数和角度。
 *
 *   study/figures/<讲义 id>.json   { "<消息 id>:<第几张>": { params, az, el } }
 *
 * 图本身写在老师的回答里，跟着会话存；这里只存学生动过的部分。和讲义同生同灭。
 */
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { StudyFigureState, StudyFigureStates } from "@pi-desktop/shared";
import { StudyLibraryError } from "./study-library";

const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const KEY_RE = /^[\w.:-]{1,200}$/;
const PARAM_RE = /^[\p{L}][\p{L}\d]{0,40}$/u;
const MAX_FIGURES = 2000;
const MAX_PARAMS = 16;

function cleanState(value: unknown): StudyFigureState | null {
  if (!value || typeof value !== "object") return null;
  const input = value as Record<string, unknown>;
  const number = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const az = number(input.az);
  const el = number(input.el);
  if (az === null || el === null || !input.params || typeof input.params !== "object") return null;
  const params: Record<string, number> = {};
  for (const [name, raw] of Object.entries(input.params).slice(0, MAX_PARAMS)) {
    const v = number(raw);
    if (v !== null && PARAM_RE.test(name) && name !== "constructor") params[name] = v;
  }
  return { params, az, el };
}

function parseStates(text: string): Map<string, StudyFigureState> {
  const parsed = JSON.parse(text) as unknown;
  const out = new Map<string, StudyFigureState>();
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return out;
  for (const [key, value] of Object.entries(parsed)) {
    const state = KEY_RE.test(key) ? cleanState(value) : null;
    if (state) out.set(key, state);
  }
  return out;
}

export function createStudyFigureStore(dataDir: string, logger?: { warn: (message: string) => void }) {
  const dir = join(dataDir, "study", "figures");
  // 改动串行执行：连着拖几张图时，后写的不会盖掉先写的。
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const run = chain.then(task, task);
    chain = run.catch(() => undefined);
    return run;
  };
  const pathOf = (id: string) => {
    if (!ID_RE.test(id)) throw new StudyLibraryError("讲义 id 无效", "INVALID_ARGUMENT");
    return join(dir, `${id}.json`);
  };
  async function load(id: string): Promise<Map<string, StudyFigureState>> {
    const path = pathOf(id);
    try {
      return parseStates(await readFile(path, "utf8"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        // 位置丢了不要紧，图还在对话里：从老师画的样子开始。
        logger?.warn(`study figure states unreadable, starting from the teacher's version: ${String(error)}`);
      }
      return new Map();
    }
  }

  return {
    read(id: string): Promise<StudyFigureStates> {
      return serial(async () => Object.fromEntries(await load(id)));
    },
    save(id: string, key: unknown, state: unknown): Promise<void> {
      return serial(async () => {
        if (typeof key !== "string" || !KEY_RE.test(key)) throw new StudyLibraryError("图的编号无效", "INVALID_ARGUMENT");
        const next = state === null ? null : cleanState(state);
        if (state !== null && !next) throw new StudyLibraryError("图的位置无效", "INVALID_ARGUMENT");
        const path = pathOf(id);
        const states = await load(id);
        states.delete(key);
        if (next) states.set(key, next);
        const kept = [...states].slice(-MAX_FIGURES);
        await mkdir(dir, { recursive: true });
        const temp = `${path}.${process.pid}.tmp`;
        await writeFile(temp, JSON.stringify(Object.fromEntries(kept)));
        await rename(temp, path);
      });
    },
    remove(id: string): Promise<void> {
      return serial(() => rm(pathOf(id), { force: true }));
    },
  };
}
