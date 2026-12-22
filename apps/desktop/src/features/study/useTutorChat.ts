/**
 * 一份讲义的对话：读历史、发问题、接老师一字一字的回答、停下、重试。
 *
 * 一份讲义对应一个会话（StudyDocument.sessionId），第一次提问时才创建。
 * 这里直接用会话 API 和 agent 事件，不经过桌面版的全局聊天状态。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AgentPromptAttachment, StudyDocument, UiMessage } from "@pi-desktop/shared";
import { api } from "../../lib/api";
import { inheritedSessionModelBinding } from "../../lib/session-model";
import { useAppStore } from "../../stores/app-store";
import { useHasUsableModel } from "../startup/AppOverlayHost";
import { studyApi } from "./study-api";
import { ensureTutorMode, TUTOR_MODE_ID } from "./tutor";
import { dropFrom, mergeSnapshot, upsertMessage } from "./tutor-history";
import { parseFigure } from "./figure/spec";
import { type CarriedFigure, composeQuestion, type QuestionContext, type ReplyPart, readStudentMessage, readTeacherReply, type StudentMessageView } from "./tutor-messages";

/** 发问题时带的图片：圈出的那块和整页（或只有整页）。 */
export type QuestionImages = {
  crop?: Blob;
  page?: Blob;
  snipDataUrl?: string;
};

export type Question = {
  /** 学生说的话（快捷问题、回复按钮或打的字）。 */
  text: string;
  /** 对话里怎么显示这条：圈着问、带着某页问，还是只有一句话。 */
  display: { kind: StudentMessageView["kind"]; page?: number };
  /** 学生动过、要一起带上的图。 */
  figure?: CarriedFigure;
  /** 材料说明和图片；裁图、抽字要一会儿，发出去前再准备。 */
  prepare?: () => Promise<{ context: QuestionContext; images?: QuestionImages }>;
};

export type ChatItem =
  | {
      type: "student";
      id: string;
      text: string;
      kind: StudentMessageView["kind"];
      page?: number;
      /** 带着图提问时，图现在的样子（一小句）。 */
      figure?: string;
      snipDataUrl?: string;
      snipRef?: string;
    }
  | {
      type: "teacher";
      id: string;
      body: string;
      parts: ReplyPart[];
      replies: string[];
      /** 这次打开讲义后刚讲的，不是从历史里读出来的。 */
      live: boolean;
      streaming: boolean;
      stopped: boolean;
    }
  | { type: "error"; id: string; reason: "network" | "nokey" | "model"; message?: string };

/** 老师此刻在干什么。 */
export type TeacherPhase = "idle" | "thinking" | "computing" | "speaking";

/** 等到这么久还没出字，提示从“在想”换成“要算一下”。 */
const COMPUTING_AFTER_MS = 6000;
const HISTORY_LIMIT = 400;

type LocalStudent = {
  id: string;
  question: Question;
  snipDataUrl?: string;
  /** 已经提交给 agent；没提交（比如没密钥）时重试要从头发。 */
  submitted: boolean;
};

/** 回答里画不出来的图；没有就返回 null。 */
function figureProblem(parts: ReplyPart[]): string | null {
  for (const part of parts) {
    if (part.type !== "figure" || part.drawing) continue;
    if (part.source === undefined) return "没有写图的说明";
    const parsed = parseFigure(part.source);
    if (!parsed.ok) return parsed.reason;
  }
  return null;
}

type TurnFailure = { forStudentId: string; reason: "network" | "nokey" | "model"; message?: string };

function errorReason(error: unknown): "network" | "model" {
  const code = (error as { code?: string } | null)?.code ?? "";
  const message = String((error as { message?: string } | null)?.message ?? error ?? "");
  if (/NETWORK|TIMEOUT|ECONN|ENOTFOUND|fetch failed|network/i.test(`${code} ${message}`)) return "network";
  return "model";
}

async function blobBytes(blob: Blob): Promise<ArrayBuffer> {
  return blob.arrayBuffer();
}

export function useTutorChat(document: StudyDocument, onDocumentChange: (doc: StudyDocument) => void) {
  const providers = useAppStore((s) => s.providers);
  const providerModels = useAppStore((s) => s.providerModels);
  const settings = useAppStore((s) => s.settings);
  const recentModels = useAppStore((s) => s.recentModels);
  const workspacePath = useAppStore((s) => s.workspace?.path ?? null);

  const [sessionId, setSessionId] = useState<string | undefined>(document.sessionId);
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [loading, setLoading] = useState<boolean>(!!document.sessionId);
  const [running, setRunning] = useState(false);
  const [sawText, setSawText] = useState(false);
  const [slow, setSlow] = useState(false);
  const [locals, setLocals] = useState<LocalStudent[]>([]);
  const [failure, setFailure] = useState<TurnFailure | null>(null);
  const snips = useRef(new Map<string, string>());
  const sessionRef = useRef(sessionId);
  sessionRef.current = sessionId;
  const docRef = useRef(document);
  docRef.current = document;
  const lastStudentId = useRef<string | null>(null);
  /** 这次打开讲义后刚讲的回答。 */
  const liveIds = useRef(new Set<string>());
  /** 图没画出来、已经请老师改用文字讲过的回答。 */
  const toldInWords = useRef(new Set<string>());

  const reload = useCallback(async (id: string) => {
    const result = await api.getSession(id, { messageLimit: HISTORY_LIMIT });
    if (sessionRef.current !== id) return;
    // 只合并不替换：agent_end 时最后的回答可能还没落库，快照里没有它。
    setMessages((current) => mergeSnapshot(result.session?.messages ?? [], current));
  }, []);

  // 打开讲义时读历史。
  useEffect(() => {
    const id = document.sessionId;
    if (!id) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void Promise.all([
      api.getSession(id, { messageLimit: HISTORY_LIMIT }),
      api.getStatus(id).catch(() => null),
    ])
      .then(([result, status]) => {
        if (cancelled) return;
        setMessages(result.session?.messages ?? []);
        setRunning(!!status?.status?.isRunning);
      })
      .catch((error: unknown) => console.error("[study] 读对话失败", error))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // 只在换讲义时重读；同一讲义里新建会话后由发送流程自己维护。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [document.id]);

  // 老师的回答一字一字进来。
  useEffect(() => {
    return api.onAgentEvent((envelope) => {
      if (envelope.sessionId !== sessionRef.current || envelope.parentToolCallId) return;
      const event = envelope.event;
      switch (event.type) {
        case "agent_start":
          setRunning(true);
          setSawText(false);
          setSlow(false);
          break;
        case "message_start":
        case "message_end":
          if (event.message.role === "assistant") liveIds.current.add(event.message.id);
          if (event.message.role === "assistant" && event.message.content) setSawText(true);
          setMessages((current) => upsertMessage(current, event.message));
          break;
        case "message_update":
          if (event.deltaText) setSawText(true);
          setMessages((current) => {
            const index = current.findIndex((m) => m.id === event.message.id);
            if (event.stream !== "delta" || index < 0) return upsertMessage(current, event.message);
            const prior = current[index];
            const next = [...current];
            next[index] = {
              ...prior,
              ...event.message,
              content: event.resetText ? (event.deltaText ?? "") : prior.content + (event.deltaText ?? ""),
              thinking: event.resetThinking
                ? (event.deltaThinking ?? "")
                : (prior.thinking ?? "") + (event.deltaThinking ?? ""),
            };
            return next;
          });
          break;
        case "user_message_persisted":
          setMessages((current) =>
            upsertMessage(current.filter((m) => m.id !== event.optimisticMessageId), event.message),
          );
          break;
        case "error":
          setFailure((prev) => prev ?? { forStudentId: lastStudentId.current ?? "", reason: errorReason(event.error), message: event.error.message });
          break;
        case "status":
          setRunning(!!event.status.isRunning);
          break;
        case "agent_end":
          setRunning(false);
          void reload(envelope.sessionId);
          break;
        default:
          break;
      }
    });
  }, [reload]);

  // “在想”久了换成“要算一下”。
  useEffect(() => {
    if (!running || sawText) {
      setSlow(false);
      return;
    }
    const timer = window.setTimeout(() => setSlow(true), COMPUTING_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [running, sawText]);

  const ensureSession = useCallback(async (): Promise<string> => {
    if (sessionRef.current) {
      // 老对话也要用上新版的讲法；更新不了时照旧版继续，不挡提问。
      await ensureTutorMode().catch((error: unknown) => console.warn("[study] 老师的讲法没更新上", error));
      return sessionRef.current;
    }
    await ensureTutorMode();
    const binding = inheritedSessionModelBinding({
      settings,
      providers,
      recentModels,
      discovered: providers.flatMap((provider) => providerModels[provider.id] ?? []),
    });
    const created = await api.createSession({
      title: docRef.current.title,
      mode: TUTOR_MODE_ID,
      providerId: binding.providerId,
      modelId: binding.modelId,
      projectPath: workspacePath ?? undefined,
    });
    const id = created.session.id;
    sessionRef.current = id;
    setSessionId(id);
    const updated = await studyApi.update(docRef.current.id, { sessionId: id });
    onDocumentChange(updated);
    return id;
  }, [settings, providers, recentModels, providerModels, workspacePath, onDocumentChange]);

  // 有没有能用的模型（填了密钥的服务），和启动引导用的判断一致。
  const hasUsableModel = useHasUsableModel();

  const waitUntilIdle = useCallback(async (id: string) => {
    for (let i = 0; i < 40; i += 1) {
      const status = await api.getStatus(id).catch(() => null);
      if (!status?.status?.isRunning) return;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }, []);

  /** 真正提交一条学生消息（第一次发或重试）。 */
  const submit = useCallback(
    async (local: LocalStudent, options: { truncateFromMessageId?: string } = {}) => {
      setFailure(null);
      lastStudentId.current = local.id;
      if (!hasUsableModel) {
        setFailure({ forStudentId: local.id, reason: "nokey" });
        return;
      }
      try {
        const id = await ensureSession();
        if (running) {
          // 老师讲着的时候又问：先停下当前的，再回答新的，不排队。
          await api.abort(id).catch(() => undefined);
          await waitUntilIdle(id);
        }
        const { figure } = local.question;
        const prepared = local.question.prepare ? await local.question.prepare() : figure ? { context: { kind: "reply" } as const } : null;
        const images: QuestionImages = (prepared && "images" in prepared ? prepared.images : undefined) ?? {};
        if (images.snipDataUrl) {
          snips.current.set(local.id, images.snipDataUrl);
          setLocals((current) => current.map((item) => (item.id === local.id ? { ...item, snipDataUrl: images.snipDataUrl } : item)));
        }
        const files = [
          images.crop ? { name: "圈出的地方.png", mimeType: "image/png", data: await blobBytes(images.crop) } : null,
          images.page ? { name: "整页.jpg", mimeType: "image/jpeg", data: await blobBytes(images.page) } : null,
        ].filter((file): file is { name: string; mimeType: string; data: ArrayBuffer } => file !== null);
        const pasted = files.length ? (await api.pasteFiles(id, files)).files : [];
        const attachments: AgentPromptAttachment[] = pasted.map((file) => ({
          path: file.path,
          name: file.name,
          kind: file.kind,
          mimeType: file.mimeType,
          size: file.size,
          ...(file.localReference ? { localReference: file.localReference } : {}),
        }));
        setLocals((current) => current.map((item) => (item.id === local.id ? { ...item, submitted: true } : item)));
        const truncateFrom = options.truncateFromMessageId;
        if (truncateFrom) setMessages((current) => dropFrom(current, truncateFrom));
        setRunning(true);
        setSawText(false);
        await api.prompt({
          sessionId: id,
          content: prepared ? composeQuestion(local.question.text, prepared.context, figure) : local.question.text.trim(),
          attachments,
          messageId: local.id,
          ...(options.truncateFromMessageId ? { truncateFromMessageId: options.truncateFromMessageId } : {}),
        });
      } catch (error) {
        console.error("[study] 提问失败", error);
        setRunning(false);
        setFailure({ forStudentId: local.id, reason: errorReason(error), message: (error as Error)?.message });
      }
    },
    [ensureSession, hasUsableModel, running, waitUntilIdle],
  );

  const ask = useCallback(
    (question: Question) => {
      const local: LocalStudent = { id: crypto.randomUUID(), question, submitted: false };
      setLocals((current) => [...current, local]);
      void submit(local);
    },
    [submit],
  );

  const stop = useCallback(() => {
    const id = sessionRef.current;
    if (id) void api.abort(id).catch(() => undefined);
  }, []);

  /** 重试：问题还在，重新问同一个问题。 */
  const retry = useCallback(() => {
    if (!failure) return;
    const local = locals.find((item) => item.id === failure.forStudentId);
    if (local && !messages.some((m) => m.id === local.id)) {
      void submit(local);
      return;
    }
    // 问题已存进对话：从这条开始重新问，替换掉失败的那次。
    const persisted = messages.find((m) => m.id === failure.forStudentId && m.role === "user");
    if (!persisted) {
      setFailure(null);
      return;
    }
    const view = readStudentMessage(persisted.content);
    const again: LocalStudent = {
      id: crypto.randomUUID(),
      question: {
        text: view.text,
        display: { kind: view.kind, page: view.page },
        ...(view.figure ? { figure: { caption: view.figure, description: "" } } : {}),
      },
      snipDataUrl: snips.current.get(persisted.id),
      submitted: false,
    };
    // 原样带回原来的内容和附件。
    setLocals((current) => [...current, again]);
    lastStudentId.current = again.id;
    setFailure(null);
    // 这条和失败的那次回答会被截掉，界面上先拿掉，免得合并快照时又留下来。
    setMessages((current) => dropFrom(current, persisted.id));
    void (async () => {
      const id = sessionRef.current;
      if (!id) return;
      try {
        setRunning(true);
        setSawText(false);
        await api.prompt({
          sessionId: id,
          content: persisted.content,
          attachments: (persisted.attachments ?? [])
            .filter((a): a is typeof a & { kind: "image" | "file" } => a.kind !== "session")
            .map((a) => ({ path: a.ref, name: a.name, kind: a.kind, mimeType: a.mimeType, size: a.size })),
          messageId: again.id,
          truncateFromMessageId: persisted.id,
        });
        snips.current.set(again.id, snips.current.get(persisted.id) ?? "");
      } catch (error) {
        setRunning(false);
        setFailure({ forStudentId: again.id, reason: errorReason(error), message: (error as Error)?.message });
      }
    })();
  }, [failure, locals, messages, submit]);

  const items = useMemo<ChatItem[]>(() => {
    const out: ChatItem[] = [];
    const persistedIds = new Set(messages.map((m) => m.id));
    for (const message of messages) {
      if (message.parentToolCallId) continue;
      if (message.role === "user") {
        const view = readStudentMessage(message.content);
        if (view.kind === "hidden") continue;
        const image = message.attachments?.find((a) => a.kind === "image");
        out.push({
          type: "student",
          id: message.id,
          text: view.text,
          kind: view.kind,
          page: view.page,
          ...(view.figure ? { figure: view.figure } : {}),
          snipDataUrl: view.kind === "circle" ? snips.current.get(message.id) : undefined,
          snipRef: view.kind === "circle" ? image?.ref : undefined,
        });
      } else if (message.role === "assistant") {
        if (message.status === "error" || message.error) {
          out.push({
            type: "error",
            id: `err-${message.id}`,
            reason: errorReason(message.error),
            message: message.error?.message,
          });
          continue;
        }
        if (!message.content.trim()) continue;
        const streaming = message.status === "streaming";
        const view = readTeacherReply(message.content, streaming);
        out.push({
          type: "teacher",
          id: message.id,
          body: view.body,
          // 停下时没写完的图不算画坏，直接不显示。
          parts: message.status === "aborted" ? view.parts.filter((part) => part.type === "text" || (part.source !== undefined && parseFigure(part.source).ok)) : view.parts,
          replies: view.replies,
          live: liveIds.current.has(message.id),
          streaming,
          stopped: message.status === "aborted",
        });
      }
    }
    for (const local of locals) {
      if (persistedIds.has(local.id) || local.question.display.kind === "hidden") continue;
      out.push({
        type: "student",
        id: local.id,
        text: local.question.text,
        kind: local.question.display.kind,
        page: local.question.display.page,
        ...(local.question.figure ? { figure: local.question.figure.caption } : {}),
        snipDataUrl: local.snipDataUrl,
      });
    }
    if (failure) {
      const last = out.at(-1);
      if (!(last?.type === "error")) {
        out.push({ type: "error", id: `fail-${failure.forStudentId}`, reason: failure.reason, message: failure.message });
      }
    }
    return out;
  }, [messages, locals, failure]);

  const phase: TeacherPhase = !running ? "idle" : sawText ? "speaking" : slow ? "computing" : "thinking";

  // 学生回应之后旧按钮消失，只留最新一组：只有最后一条是老师的回答、而且讲完了，才给按钮。
  const last = items.at(-1);
  // 图没画出来：自动请老师改用文字把这一步讲完，每条回答只请一次。
  const lastUser = messages.findLast((m) => m.role === "user" && !m.parentToolCallId);
  const problem =
    !running && last?.type === "teacher" && last.live && !last.stopped && !(lastUser && readStudentMessage(lastUser.content).kind === "hidden")
      ? figureProblem(last.parts)
      : null;
  const problemId = problem !== null && last && !toldInWords.current.has(last.id) ? last.id : null;
  useEffect(() => {
    if (!problemId || problem === null || toldInWords.current.has(problemId)) return;
    toldInWords.current.add(problemId);
    console.warn("[study] 图没画出来，改用文字讲：", problem);
    ask({ text: "", display: { kind: "hidden" }, prepare: async () => ({ context: { kind: "figure-failed", reason: problem } }) });
  }, [problemId, problem, ask]);

  const replies = !running && last?.type === "teacher" && !last.stopped && !problemId ? last.replies : [];

  return { items, phase, running, loading, replies, ask, stop, retry, sessionId };
}
