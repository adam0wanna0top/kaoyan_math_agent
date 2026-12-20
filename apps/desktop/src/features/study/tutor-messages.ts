/**
 * 「上岸」老师对话的消息格式：学生消息前面的材料说明块，老师回答末尾的按钮行。
 * 只做字符串处理，不碰界面和接口，方便单独测试。
 */

// ---------- 学生消息 ----------

export type QuestionContext =
  | { kind: "circle"; page: number; title: string; regionText: string; pageText: string }
  | { kind: "page"; page: number; title: string; pageText: string }
  | { kind: "none"; title: string };

const CONTEXT_RE = /^<study-context\b([^>]*)>[\s\S]*?<\/study-context>\s*/;

/** 讲义标题和抽出来的文字来自 PDF，挡掉里面恰好出现的结束标记，免得读回时切错位置。 */
function material(text: string): string {
  return text.replace(/<\/?study-context/gi, (tag) => tag.replace("<", "‹"));
}

/** 拼出发给模型的完整内容：材料说明块 + 学生的话。 */
export function composeQuestion(question: string, context: QuestionContext): string {
  const lines: string[] = [];
  if (context.kind === "circle") {
    lines.push(
      `<study-context kind="circle" page="${context.page}">`,
      `学生在讲义《${material(context.title)}》第 ${context.page} 页圈出了一处来问。图 1 是圈出的地方（橙色框），图 2 是整页（橙色框标出位置）。`,
      `圈中文字（从 PDF 抽取，公式可能不准）：${material(context.regionText) || "（没抽到文字）"}`,
      `本页文字（从 PDF 抽取）：${material(context.pageText) || "（没抽到文字）"}`,
      "</study-context>",
    );
  } else if (context.kind === "page") {
    lines.push(
      `<study-context kind="page" page="${context.page}">`,
      `学生没有圈，正在看讲义《${material(context.title)}》第 ${context.page} 页，图片是这一页。`,
      `本页文字（从 PDF 抽取）：${material(context.pageText) || "（没抽到文字）"}`,
      "</study-context>",
    );
  } else {
    lines.push(
      `<study-context kind="none">`,
      `学生正在看讲义《${material(context.title)}》，这次没有带讲义内容。`,
      "</study-context>",
    );
  }
  return `${lines.join("\n")}\n${question.trim()}`;
}

export type StudentMessageView = {
  text: string;
  kind: "circle" | "page" | "none" | "plain";
  page?: number;
};

/** 从存下来的学生消息里拿回学生自己说的话和附带的材料类型。 */
export function readStudentMessage(content: string): StudentMessageView {
  const match = CONTEXT_RE.exec(content);
  if (!match) return { text: content, kind: "plain" };
  const attrs = match[1];
  const kind = /kind="(circle|page|none)"/.exec(attrs)?.[1] as StudentMessageView["kind"] | undefined;
  const page = Number(/page="(\d+)"/.exec(attrs)?.[1]);
  return {
    text: content.slice(match[0].length),
    kind: kind ?? "plain",
    ...(Number.isFinite(page) && page > 0 ? { page } : {}),
  };
}

// ---------- 老师的回答 ----------

const BUTTONS_RE = /\n?[ \t]*\[\[\s*按钮\s*[:：]([^\]\n]*)\]\]\s*$/;

export type TeacherReplyView = {
  /** 去掉按钮行之后的正文。 */
  body: string;
  /** 老师给的回复按钮；没有时为空。 */
  replies: string[];
};

/**
 * 单独占一行的 `$$…$$` 改成三行写法。共用的 Markdown 把同一行里的
 * `$$…$$` 当行内公式排（分式会被压扁），老师讲题时独占一行的公式应当居中大字显示。
 * 代码块里的内容不动。
 */
function displayMathBlocks(body: string): string {
  let inFence = false;
  return body
    .split("\n")
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
      if (inFence) return line;
      const match = /^\s*\$\$([^$]+)\$\$\s*$/.exec(line);
      return match ? `$$\n${match[1].trim()}\n$$` : line;
    })
    .join("\n");
}

/**
 * 拆出正文和按钮。还在一字一字出来时，末尾没写完的 `[[` 先藏起来，
 * 免得学生看到半截按钮行。
 */
export function readTeacherReply(text: string, streaming = false): TeacherReplyView {
  const trimmed = text.replace(/\s+$/, "");
  const match = BUTTONS_RE.exec(trimmed);
  if (match) {
    const replies = match[1]
      .split(/[|｜]/)
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 3)
      .map((item) => item.slice(0, 20));
    return { body: displayMathBlocks(trimmed.slice(0, match.index).replace(/\s+$/, "")), replies };
  }
  if (streaming) {
    const open = trimmed.lastIndexOf("[[");
    if (open >= 0 && !trimmed.slice(open).includes("]]")) {
      return { body: displayMathBlocks(trimmed.slice(0, open).replace(/\s+$/, "")), replies: [] };
    }
  }
  return { body: displayMathBlocks(trimmed), replies: [] };
}
