/**
 * 「上岸」老师对话的消息格式：学生消息前面的材料说明块，老师回答末尾的按钮行。
 * 只做字符串处理，不碰界面和接口，方便单独测试。
 */

// ---------- 学生消息 ----------

export type QuestionContext =
  | { kind: "circle"; page: number; title: string; regionText: string; pageText: string }
  | { kind: "page"; page: number; title: string; pageText: string }
  | { kind: "none"; title: string }
  /** 点按钮回应，没带新材料；只在带着图时才写进消息。 */
  | { kind: "reply" }
  /** 应用自动发的：刚才那张图没画出来，请老师改用文字讲。界面上不显示。 */
  | { kind: "figure-failed"; reason: string };

/** 学生动过的图，提问时自动带上。 */
export type CarriedFigure = {
  /** 学生消息下面显示的一小句，例如“a = 1.50”。 */
  caption: string;
  /** 给老师看的完整说明。 */
  description: string;
};

const CONTEXT_RE = /^<study-context\b([^>]*)>[\s\S]*?<\/study-context>\s*/;

/** 讲义标题和抽出来的文字来自 PDF，挡掉里面恰好出现的结束标记，免得读回时切错位置。 */
function material(text: string): string {
  return text.replace(/<\/?study-context/gi, (tag) => tag.replace("<", "‹"));
}

function attribute(text: string): string {
  return text.replace(/["<>\n]/g, " ").trim().slice(0, 80);
}

/** 拼出发给模型的完整内容：材料说明块 + 学生的话。 */
export function composeQuestion(question: string, context: QuestionContext, figure?: CarriedFigure): string {
  const lines: string[] = [];
  const carried = figure ? ` figure="${attribute(figure.caption)}"` : "";
  if (context.kind === "figure-failed") {
    return [
      `<study-context kind="figure-failed">`,
      `应用提示：你刚才的图没能画出来（${material(context.reason).slice(0, 200)}），学生看不到它。请不要再画图，直接用文字和公式把这一步讲清楚，讲法不要依赖那张图，也不用道歉或解释原因。`,
      "</study-context>",
    ].join("\n");
  }
  if (context.kind === "circle") {
    lines.push(
      `<study-context kind="circle" page="${context.page}"${carried}>`,
      `学生在讲义《${material(context.title)}》第 ${context.page} 页圈出了一处来问。图 1 是圈出的地方（橙色框），图 2 是整页（橙色框标出位置）。`,
      `圈中文字（从 PDF 抽取，公式可能不准）：${material(context.regionText) || "（没抽到文字）"}`,
      `本页文字（从 PDF 抽取）：${material(context.pageText) || "（没抽到文字）"}`,
    );
  } else if (context.kind === "page") {
    lines.push(
      `<study-context kind="page" page="${context.page}"${carried}>`,
      `学生没有圈，正在看讲义《${material(context.title)}》第 ${context.page} 页，图片是这一页。`,
      `本页文字（从 PDF 抽取）：${material(context.pageText) || "（没抽到文字）"}`,
    );
  } else if (context.kind === "none") {
    lines.push(
      `<study-context kind="none"${carried}>`,
      `学生正在看讲义《${material(context.title)}》，这次没有带讲义内容。`,
    );
  } else {
    if (!figure) return question.trim();
    lines.push(`<study-context kind="reply"${carried}>`);
  }
  if (figure) lines.push(material(figure.description));
  lines.push("</study-context>");
  return `${lines.join("\n")}\n${question.trim()}`;
}

export type StudentMessageView = {
  text: string;
  /** hidden 是应用自动发的，界面上不显示。 */
  kind: "circle" | "page" | "none" | "plain" | "hidden";
  page?: number;
  /** 提问时带着的图，那一小句说明。 */
  figure?: string;
};

/** 从存下来的学生消息里拿回学生自己说的话和附带的材料类型。 */
export function readStudentMessage(content: string): StudentMessageView {
  const match = CONTEXT_RE.exec(content);
  if (!match) return { text: content, kind: "plain" };
  const attrs = match[1];
  if (/\bkind="figure-failed"/.test(attrs)) return { text: "", kind: "hidden" };
  const kind = /\bkind="(circle|page|none)"/.exec(attrs)?.[1] as "circle" | "page" | "none" | undefined;
  const page = Number(/\bpage="(\d+)"/.exec(attrs)?.[1]);
  const figure = /\bfigure="([^"]*)"/.exec(attrs)?.[1];
  return {
    text: content.slice(match[0].length),
    kind: kind ?? "plain",
    ...(Number.isFinite(page) && page > 0 ? { page } : {}),
    ...(figure ? { figure } : {}),
  };
}

// ---------- 老师的回答 ----------

const BUTTONS_RE = /\n?[ \t]*\[\[\s*按钮\s*[:：]([^\]\n]*)\]\]\s*$/;

export type ReplyPart =
  | { type: "text"; body: string }
  | {
      type: "figure";
      /** 这条回答里的第几张图，从 0 开始。 */
      index: number;
      /** 图的说明原文；还没写完或漏写时没有。 */
      source?: string;
      /** 还在写图的说明。 */
      drawing: boolean;
    };

export type TeacherReplyView = {
  /** 去掉按钮行和图之后的正文。 */
  body: string;
  /** 文字和图按先后排好。 */
  parts: ReplyPart[];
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

const FIGURE_LANG = /^(figure|fig|json5?|图)$/i;
/** 图的说明在正文里的占位；私有区字符，老师不会写到。 */
const SLOT = (index: number) => `\uE000${index}\uE001`;
const SLOT_RE = /\uE000(\d+)\uE001/;
const MARK_RE = /\[\[\s*图\s*\d*\s*\]\]/g;

type FigureSource = { source: string; closed: boolean };

/** 取出 ```figure 代码块，原处换成占位。没写完的那块也取出来，免得学生看到半截 JSON。 */
function takeFigures(text: string): { rest: string; figures: FigureSource[] } {
  const figures: FigureSource[] = [];
  const out: string[] = [];
  let open: { fence: string; lines: string[] } | null = null;
  for (const line of text.split("\n")) {
    if (open) {
      if (line.trim().startsWith(open.fence) && !line.trim().replace(/`/g, "")) {
        figures.push({ source: open.lines.join("\n"), closed: true });
        out.push(SLOT(figures.length - 1));
        open = null;
      } else open.lines.push(line);
      continue;
    }
    const start = /^\s*(`{3,})\s*([^\s`{]*)\s*$/.exec(line);
    if (start && FIGURE_LANG.test(start[2])) open = { fence: start[1], lines: [] };
    else out.push(line);
  }
  if (open) {
    figures.push({ source: open.lines.join("\n"), closed: false });
    out.push(SLOT(figures.length - 1));
  }
  return { rest: out.join("\n"), figures };
}

/**
 * 拆出文字、图和按钮。
 *
 * 图的说明很长，老师把它写在回答最后，正文里用单独一行 `[[图]]` 占位，这样文字不用等图；
 * 没写占位时图就放在说明所在的地方。还在一字一字出来时，末尾没写完的 `[[` 和代码块
 * 开头先藏起来，免得学生看到半截。
 */
export function readTeacherReply(text: string, streaming = false): TeacherReplyView {
  let written = text.replace(/\s+$/, "");
  // 按钮行后面刚冒出来的 “```fig” 也先藏起来，否则按钮行会被当成正文闪一下。
  if (streaming) written = written.replace(/(^|\n)[ \t]*`{1,}[A-Za-z]*$/, "$1");
  const { rest, figures } = takeFigures(written);
  // 图的说明写在按钮行后面时，把它挪到按钮前面再认按钮。
  let main = rest.replace(/\s+$/, "");
  let tail = "";
  for (;;) {
    const slot = /\s*(\uE000\d+\uE001)$/.exec(main);
    if (!slot) break;
    tail = `\n${slot[1]}${tail}`;
    main = main.slice(0, slot.index).replace(/\s+$/, "");
  }
  let replies: string[] = [];
  const match = BUTTONS_RE.exec(main);
  if (match) {
    replies = match[1].split(/[|｜]/).map((item) => item.trim()).filter(Boolean).slice(0, 3).map((item) => item.slice(0, 20));
    main = main.slice(0, match.index);
  } else if (streaming && !tail) {
    const open = main.lastIndexOf("[[");
    if (open >= 0 && !main.slice(open).includes("]]")) main = main.slice(0, open);
  }
  main = main.replace(/\s+$/, "") + tail;

  // 占位和图按先后一一对应；有占位的图不再放在说明所在的地方。
  let marks = 0;
  main = main.replace(MARK_RE, () => `\uE000m${marks++}\uE001`);
  for (let i = 0; i < Math.min(marks, figures.length); i += 1) main = main.replace(SLOT(i), "");
  main = main.replace(/\uE000m(\d+)\uE001/g, (_, i: string) => SLOT(Number(i)));

  const parts: ReplyPart[] = [];
  const pushText = (value: string) => {
    const body = displayMathBlocks(value.trim());
    if (body) parts.push({ type: "text", body });
  };
  for (let left = main; ; ) {
    const slot = SLOT_RE.exec(left);
    if (!slot) {
      pushText(left);
      break;
    }
    pushText(left.slice(0, slot.index));
    const index = Number(slot[1]);
    const figure = figures[index];
    const drawing = streaming && !figure?.closed;
    parts.push({ type: "figure", index, drawing, ...(figure && !drawing ? { source: figure.source } : {}) });
    left = left.slice(slot.index + slot[0].length);
  }
  return { body: parts.flatMap((part) => (part.type === "text" ? [part.body] : [])).join("\n\n"), parts, replies };
}
