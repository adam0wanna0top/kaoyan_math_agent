/**
 * 右边和老师的对话：学生的消息靠右（圈着问时带小截图），老师的消息靠左、
 * 不用气泡、公式单独成行放浅色小框。底部是输入框和发送 / 停下按钮。
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { Markdown } from "../../components/Markdown";
import { api } from "../../lib/api";
import { useAppStore } from "../../stores/app-store";
import { FigureCard } from "./figure/FigureCard";
import type { FigureStore } from "./figure/figure-store";
import { type FigureRoles, figureRoles } from "./figure/roles";
import { ChatIllustration, IconRing, IconSend, IconStop } from "./study-icons";
import type { ChatItem, TeacherPhase, useTutorChat } from "./useTutorChat";

export type ComposerChip = { type: "circle" | "page"; page: number };

type Props = {
  chat: ReturnType<typeof useTutorChat>;
  figures: FigureStore;
  /** 上次每张图停在哪读回来了没有；没读回来先不画，免得图跳一下。 */
  figuresReady: boolean;
  chip: ComposerChip | null;
  composerRef: RefObject<HTMLTextAreaElement | null>;
  onClearChip: () => void;
  onSend: (text: string) => void;
  onReply: (text: string) => void;
};

const STICK_DISTANCE = 48;
const NO_ITEMS: ChatItem[] = [];

const figureKey = (messageId: string, index: number) => `${messageId}:${index}`;

export function ChatPane({ chat, figures, figuresReady, chip, composerRef, onClearChip, onSend, onReply }: Props) {
  const { items: allItems, phase, running, loading, replies, stop, retry, sessionId } = chat;
  const items = figuresReady ? allItems : NO_ITEMS;
  useSyncExternalStore(figures.subscribe, figures.getVersion);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [showLatest, setShowLatest] = useState(false);
  const [draft, setDraft] = useState("");
  const openSettings = useAppStore((s) => s.openSettings);

  const shown = useMemo(
    () =>
      figureRoles(
        items.map((item) =>
          item.type === "teacher"
            ? { type: "teacher", figures: item.parts.flatMap((part) => (part.type === "figure" ? [{ key: figureKey(item.id, part.index), source: part.source, drawing: part.drawing }] : [])) }
            : item.type === "student"
              ? { type: "student", kind: item.kind, text: item.text }
              : { type: "other" },
        ),
      ),
    [items],
  );
  // 出了新图：上一张在放大的话，新图接着放大；上一张的“带图”也放下。
  const lastFigure = useRef<string | null>(null);
  useLayoutEffect(() => {
    const before = lastFigure.current;
    lastFigure.current = shown.current;
    if (before === shown.current) return;
    if (before) figures.peek(before)?.settle();
    if (before && figures.zoomed === before) figures.zoom(shown.current);
    if (before && shown.current) figures.carry(null);
  }, [shown, figures]);

  const scrollToLatest = () => {
    const element = scrollRef.current;
    if (!element) return;
    element.scrollTop = element.scrollHeight;
    stick.current = true;
    setShowLatest(false);
  };

  // 有新内容：在底部就跟着走；学生往上翻着看时不拽他，只亮“回到最新”。
  useLayoutEffect(() => {
    if (stick.current) scrollToLatest();
    else setShowLatest(true);
  }, [items, phase, replies.length]);

  // 刚打开时图和公式还在排版，列表会变长，输入框上的“带上第几页”出来又把列表压矮：
  // 学生碰到列表之前，一直贴着最底。
  const filled = items.length > 0;
  useEffect(() => {
    const element = scrollRef.current;
    if (!element || !filled) return;
    const observer = new ResizeObserver(scrollToLatest);
    observer.observe(element);
    for (const row of element.children) observer.observe(row);
    const stop = () => observer.disconnect();
    element.addEventListener("pointerdown", stop, { once: true });
    element.addEventListener("wheel", stop, { once: true, passive: true });
    return () => {
      stop();
      element.removeEventListener("pointerdown", stop);
      element.removeEventListener("wheel", stop);
    };
  }, [sessionId, filled]);

  const onScroll = () => {
    const element = scrollRef.current;
    if (!element) return;
    const atBottom = element.scrollHeight - element.scrollTop - element.clientHeight < STICK_DISTANCE;
    stick.current = atBottom;
    if (atBottom) setShowLatest(false);
  };

  const send = () => {
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    stick.current = true;
    onSend(text);
  };

  // 输入框随内容长高，最多 5 行左右。
  useLayoutEffect(() => {
    const element = composerRef.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(120, element.scrollHeight)}px`;
  }, [draft, composerRef]);

  const placeholder = chip?.type === "circle" ? "问问圈出的这里…" : "打字问老师…";
  const busy = running;
  const lastTeacherIndex = findLastIndex(items, (item) => item.type === "teacher");

  return (
    <section className="study-chat">
      <div className="study-messages" ref={scrollRef} onScroll={onScroll}>
        {!loading && figuresReady && items.length === 0 && phase === "idle" ? (
          <div className="study-chat-empty">
            <ChatIllustration />
            <h3>看不懂的地方，圈出来问我</h3>
            <p>用 Apple Pencil 在左边讲义上直接圈。用手指的话，先点左下角的“圈”。也可以在下面直接打字问。</p>
          </div>
        ) : null}
        {items.map((item, index) => (
          <ChatRow
            key={item.id}
            item={item}
            figures={figures}
            roles={shown.roles}
            sessionId={sessionId}
            replies={index === lastTeacherIndex && index === items.length - 1 ? replies : []}
            onReply={(text) => {
              stick.current = true;
              onReply(text);
            }}
            onRetry={retry}
            onOpenSettings={() => openSettings()}
          />
        ))}
        <ThinkingRow phase={phase} items={items} />
      </div>
      {showLatest ? (
        <button type="button" className="study-to-latest" onClick={scrollToLatest}>
          ↓ 回到最新
        </button>
      ) : null}
      <div className="study-composer">
        <div className="study-composer-box">
          {chip ? (
            <div className="study-attach">
              <IconRing />
              <span>{chip.type === "circle" ? `带上圈出的地方（第 ${chip.page} 页）` : `带上第 ${chip.page} 页`}</span>
              <button type="button" className="x" aria-label="不带这个" onClick={onClearChip}>
                ✕
              </button>
            </div>
          ) : null}
          {figures.peek(figures.carried) ? (
            <div className="study-attach figure">
              <span>带图</span>
              <button type="button" className="x" aria-label="不带图" onClick={() => figures.carry(null)}>
                ✕
              </button>
            </div>
          ) : null}
          <div className="study-composer-row">
            <textarea
              ref={composerRef}
              rows={1}
              value={draft}
              placeholder={placeholder}
              enterKeyHint="send"
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                // 打字时按键盘上的换行键发送；输入法还在选字时不发。
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  send();
                }
              }}
            />
            {busy && !draft.trim() ? (
              <button type="button" className="study-send stop" aria-label="停下" onClick={stop}>
                <IconStop />
              </button>
            ) : (
              <button type="button" className="study-send" aria-label="发送" disabled={!draft.trim()} onClick={send}>
                <IconSend />
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

function findLastIndex<T>(list: T[], test: (item: T) => boolean): number {
  for (let i = list.length - 1; i >= 0; i -= 1) if (test(list[i])) return i;
  return -1;
}

function ThinkingRow({ phase, items }: { phase: TeacherPhase; items: ChatItem[] }) {
  const last = items.at(-1);
  if (phase === "idle" || phase === "speaking") return null;
  if (last?.type === "teacher" && last.streaming && last.body) return null;
  return (
    <div className="study-msg teacher">
      <span className="study-avatar">师</span>
      <div className="study-thinking">
        <span className="study-dots">
          <i />
          <i />
          <i />
        </span>
        {phase === "computing" ? "这一步要算一下，稍等…" : "老师在想…"}
      </div>
    </div>
  );
}

const EMPTY_PARTS = [{ type: "text" as const, body: "" }];

function ChatRow({
  item,
  figures,
  roles,
  sessionId,
  replies,
  onReply,
  onRetry,
  onOpenSettings,
}: {
  item: ChatItem;
  figures: FigureStore;
  roles: FigureRoles["roles"];
  sessionId?: string;
  replies: string[];
  onReply: (text: string) => void;
  onRetry: () => void;
  onOpenSettings: () => void;
}) {
  if (item.type === "student") {
    return (
      <div className="study-msg student">
        {item.kind === "circle" ? (
          <div className="study-snip">
            <SnipImage dataUrl={item.snipDataUrl} refPath={item.snipRef} sessionId={sessionId} />
            <div className="cap">圈出的地方{item.page ? ` · 第 ${item.page} 页` : ""}</div>
          </div>
        ) : null}
        <div className="study-bubble">{item.text}</div>
        {item.kind === "page" && item.page ? <div className="study-bubble-cap">带上了第 {item.page} 页</div> : null}
        {item.figure ? <div className="study-bubble-cap">带着图：{item.figure}</div> : null}
      </div>
    );
  }
  if (item.type === "teacher") {
    return (
      <>
        {(item.parts.length ? item.parts : EMPTY_PARTS).map((part, index, all) => {
          if (part.type === "figure") {
            const key = figureKey(item.id, part.index);
            const place = roles.get(key);
            return <FigureCard key={key} store={figures} figureKey={key} source={part.source} drawing={part.drawing} role={place?.role ?? "current"} previous={item.live ? place?.previous : undefined} />;
          }
          const last = index === all.length - 1;
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: 段落只会往后长，位置固定
            <div key={index} className={`study-msg teacher${index ? " cont" : ""}${all[index + 1]?.type === "figure" ? " before-figure" : ""}`}>
              <span className="study-avatar">师</span>
              <div className="study-teacher-body prose-chat">
                {part.body ? <Markdown source={part.body} streaming={item.streaming && last} renderDiagrams={false} renderEmbeds={false} /> : null}
                {item.streaming && last ? <span className="study-caret" aria-hidden /> : null}
              </div>
            </div>
          );
        })}
        {item.stopped ? <span className="study-stopped alone">（已停下）</span> : null}
        {replies.length ? (
          <div className="study-replies">
            {replies.map((reply, index) => (
              <button
                key={reply}
                type="button"
                className={`study-reply${index === 0 ? " main" : ""}`}
                onClick={() => onReply(reply)}
              >
                {reply}
              </button>
            ))}
          </div>
        ) : null}
      </>
    );
  }
  if (item.reason === "nokey") {
    return (
      <div className="study-err">
        <b>还没设置模型密钥</b>
        老师需要先接上一个 AI 模型才能回答。到设置里填好密钥，再回来点“重试”。
        <div className="row">
          <button type="button" onClick={onOpenSettings}>
            去设置
          </button>
          <button type="button" className="sec" onClick={onRetry}>
            重试
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="study-err">
      <b>没连上老师</b>
      {item.reason === "network"
        ? "网络好像断了，你的问题还在，联网后点“重试”。"
        : `老师那边出了点问题${item.message ? `（${item.message.slice(0, 120)}）` : ""}。你的问题还在，可以点“重试”。`}
      <div className="row">
        <button type="button" onClick={onRetry}>
          重试
        </button>
      </div>
    </div>
  );
}

/** 学生消息上的小截图。刚圈的直接用本地图；读历史时从附件读回来。 */
function SnipImage({ dataUrl, refPath, sessionId }: { dataUrl?: string; refPath?: string; sessionId?: string }) {
  const [loaded, setLoaded] = useState<string | undefined>(dataUrl);
  useEffect(() => {
    if (dataUrl) {
      setLoaded(dataUrl);
      return;
    }
    if (!refPath) return;
    let cancelled = false;
    void api
      .fsReadImageDataUrl(refPath, "image/png", sessionId)
      .then((result) => {
        const url = (result as { dataUrl?: string } | null)?.dataUrl;
        if (!cancelled && url) setLoaded(url);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [dataUrl, refPath, sessionId]);
  if (!loaded) return <div className="study-snip-placeholder" />;
  return <img src={loaded} alt="圈出的地方" />;
}
