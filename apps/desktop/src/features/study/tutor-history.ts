/**
 * 对话列表的合并规则：界面上的消息一部分来自 agent 事件（当场一字一字出来），
 * 一部分来自重新读会话（数据库快照）。
 *
 * 主进程发出 agent_end 时，老师最后一条回答可能还在写库队列里（见
 * electron/main/runtime/event-persistence.ts），这时读到的快照里没有它。
 * 所以快照只能“补”和“更新”，不能把事件带来、快照里还没有的消息冲掉。
 */
import type { UiMessage } from "@pi-desktop/shared";

/** 按 id 新增或合并一条消息。 */
export function upsertMessage(messages: UiMessage[], message: UiMessage): UiMessage[] {
  const index = messages.findIndex((m) => m.id === message.id);
  if (index < 0) return [...messages, message];
  const next = [...messages];
  next[index] = { ...next[index], ...message };
  return next;
}

/**
 * 用快照更新当前列表：快照里有的以快照为准、按快照顺序；
 * 当前列表里快照还没有的（刚出完还没落库的回答）原样留在后面。
 */
export function mergeSnapshot(snapshot: UiMessage[], current: UiMessage[]): UiMessage[] {
  const known = new Set(snapshot.map((m) => m.id));
  const pending = current.filter((m) => !known.has(m.id));
  return pending.length ? [...snapshot, ...pending] : snapshot;
}

/** 重试时从某条起重新问：这条和它之后的消息先从界面上拿掉。 */
export function dropFrom(messages: UiMessage[], messageId: string): UiMessage[] {
  const index = messages.findIndex((m) => m.id === messageId);
  return index < 0 ? messages : messages.slice(0, index);
}
