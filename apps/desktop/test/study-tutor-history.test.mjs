import assert from "node:assert/strict";
import { register } from "node:module";
import test from "node:test";

register(new URL("./helpers/ts-import-hooks.mjs", import.meta.url));

const { dropFrom, mergeSnapshot, upsertMessage } = await import("../src/features/study/tutor-history.ts");
const { nudgeIntoView, placeAskPopover } = await import("../src/features/study/ask-popover.ts");

const msg = (id, role, content, extra = {}) => ({ id, role, content, ...extra });

test("agent_end 时快照里还没有老师的回答：已经显示的回答不能被冲掉", () => {
  // 真实模型一两秒就讲完，主进程发 agent_end 时回答还在写库队列里。
  const onScreen = [msg("u1", "user", "问"), msg("a1", "assistant", "先看这一步。", { status: "complete" })];
  const snapshot = [msg("u1", "user", "问")];
  assert.deepEqual(mergeSnapshot(snapshot, onScreen).map((m) => m.id), ["u1", "a1"]);
});

test("快照里有的以快照为准，顺序跟快照走", () => {
  const onScreen = [msg("u1", "user", "问"), msg("a1", "assistant", "半截", { status: "streaming" })];
  const snapshot = [msg("u1", "user", "问"), msg("a1", "assistant", "完整回答", { status: "complete" })];
  const merged = mergeSnapshot(snapshot, onScreen);
  assert.equal(merged.length, 2);
  assert.equal(merged[1].content, "完整回答");
  assert.equal(merged[1].status, "complete");
});

test("重试从某条起截掉，合并快照后不会再出现被截掉的消息", () => {
  const onScreen = [msg("u1", "user", "一"), msg("a1", "assistant", "答一"), msg("u2", "user", "二"), msg("a2", "assistant", "", { status: "error" })];
  const kept = dropFrom(onScreen, "u2");
  assert.deepEqual(kept.map((m) => m.id), ["u1", "a1"]);
  assert.deepEqual(mergeSnapshot([msg("u1", "user", "一"), msg("a1", "assistant", "答一")], kept).map((m) => m.id), ["u1", "a1"]);
  assert.equal(dropFrom(onScreen, "missing"), onScreen);
});

test("upsertMessage 新增或按 id 合并", () => {
  const list = upsertMessage([], msg("a1", "assistant", ""));
  assert.equal(upsertMessage(list, msg("a1", "assistant", "字")).at(0).content, "字");
  assert.equal(upsertMessage(list, msg("a2", "assistant", "x")).length, 2);
});

const size = { width: 236, height: 230 };

test("圈在屏幕底部附近：小窗往上收，整个留在看得见的范围里", () => {
  // 讲义栏 700 宽、可见 860 高、没滚动；圈在第 4 题（靠下）。
  const ring = { left: 115, top: 772, width: 325, height: 50 };
  const place = placeAskPopover(ring, { paneWidth: 700, viewTop: 0, viewHeight: 860 }, size);
  assert.equal(place.left, 452);
  assert.ok(place.top + size.height <= 860 - 8, `top=${place.top}`);
});

test("滚动后按当前可见范围算", () => {
  const ring = { left: 115, top: 2772, width: 325, height: 50 };
  const place = placeAskPopover(ring, { paneWidth: 700, viewTop: 2000, viewHeight: 860 }, size);
  assert.ok(place.top >= 2008 && place.top + size.height <= 2852, `top=${place.top}`);
});

test("右边放不下时放下面；下面露不全就放上面", () => {
  const wide = { left: 100, top: 100, width: 500, height: 40 };
  assert.deepEqual(placeAskPopover(wide, { paneWidth: 700, viewTop: 0, viewHeight: 860 }, size), { left: 100, top: 152 });
  const low = { left: 100, top: 700, width: 500, height: 40 };
  assert.deepEqual(placeAskPopover(low, { paneWidth: 700, viewTop: 0, viewHeight: 860 }, size), { left: 100, top: 458 });
});

test("圈在屏幕顶上：小窗不会跑到可见范围上面", () => {
  const ring = { left: 100, top: 10, width: 100, height: 20 };
  const place = placeAskPopover(ring, { paneWidth: 700, viewTop: 0, viewHeight: 860 }, size);
  assert.equal(place.top, 8);
});

test("按实际画出的位置核对：露出底边就往上挪，没露出不动", () => {
  assert.equal(nudgeIntoView({ top: 731, bottom: 958 }, 81, 952), -14);
  assert.equal(nudgeIntoView({ top: 300, bottom: 530 }, 81, 952), 0);
  // 可见范围比小窗还矮：顶边留在看得见的地方。
  assert.equal(nudgeIntoView({ top: 100, bottom: 400 }, 81, 300), -11);
});
