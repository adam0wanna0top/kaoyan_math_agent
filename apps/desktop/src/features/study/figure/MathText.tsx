import { Fragment } from "react";
import { textRuns } from "./format";

/** 图上和图下的小段文字：字母用斜体，下标上标缩小。整段公式仍用 Markdown 里的 KaTeX。 */
export function MathText({ text }: { text: string }) {
  let at = 0;
  return textRuns(text).map((run) => {
    const key = at;
    at += run.text.length + 1;
    const body = (run.text.match(/[A-Za-zα-ω]+|[^A-Za-zα-ω]+/g) ?? []).map((piece, i) =>
      // biome-ignore lint/suspicious/noArrayIndexKey: 片段按位置固定
      /^[a-zA-Zα-ω]/.test(piece) && !/^(sin|cos|tan|ln|log|exp|max|min)$/.test(piece) ? <i key={i}>{piece}</i> : <Fragment key={i}>{piece}</Fragment>,
    );
    if (run.shift === "sub") return <sub key={key}>{body}</sub>;
    if (run.shift === "sup") return <sup key={key}>{body}</sup>;
    return <Fragment key={key}>{body}</Fragment>;
  });
}
