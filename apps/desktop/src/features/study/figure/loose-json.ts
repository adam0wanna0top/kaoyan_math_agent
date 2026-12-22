/**
 * 宽松地读老师写的 JSON。模型常见的小毛病都放过：多余的逗号、注释、没加引号的
 * `2*pi`、单引号，以及字符串里没转义的 LaTeX 反斜杠（标准 JSON 会把 `\frac`
 * 读成换页符）。结构真的乱了才报错。
 */
export type Loose = string | number | boolean | null | Loose[] | { [key: string]: Loose };

export class LooseJsonError extends Error {}

const MAX_DEPTH = 40;

export function parseLooseJson(source: string): Loose {
  let at = source.indexOf("{");
  if (at < 0) throw new LooseJsonError("没有找到图的说明");

  const fail = (reason: string): never => {
    throw new LooseJsonError(`${reason}（第 ${at + 1} 个字符附近）`);
  };
  const space = () => {
    for (;;) {
      while (at < source.length && /[\s\u00A0]/.test(source[at])) at += 1;
      if (source.startsWith("//", at)) while (at < source.length && source[at] !== "\n") at += 1;
      else if (source.startsWith("/*", at)) {
        const end = source.indexOf("*/", at + 2);
        at = end < 0 ? source.length : end + 2;
      } else return;
    }
  };
  const string = (): string => {
    const quote = source[at];
    const close = quote === "“" ? "”" : quote;
    let out = "";
    at += 1;
    while (at < source.length && source[at] !== close) {
      if (source[at] === "\\" && at + 1 < source.length) {
        const next = source[at + 1];
        if (next === '"' || next === "'" || next === "\\" || next === "/") {
          out += next;
          at += 2;
          continue;
        }
        if (next === "u" && /^[0-9a-fA-F]{4}$/.test(source.slice(at + 2, at + 6))) {
          out += String.fromCharCode(Number.parseInt(source.slice(at + 2, at + 6), 16));
          at += 6;
          continue;
        }
        // `\n` 后面不跟字母才是换行；`\ne`、`\theta` 是 LaTeX，反斜杠留着。
        if (next === "n" && !/[A-Za-z]/.test(source[at + 2] ?? "")) {
          out += "\n";
          at += 2;
          continue;
        }
      }
      out += source[at];
      at += 1;
    }
    if (at >= source.length) fail("引号没有配对");
    at += 1;
    return out;
  };
  const bare = (stops: string): string => {
    const start = at;
    let depth = 0;
    while (at < source.length) {
      const c = source[at];
      if (c === "(") depth += 1;
      else if (c === ")") depth -= 1;
      else if (depth <= 0 && (stops.includes(c) || c === "\n")) break;
      at += 1;
    }
    return source.slice(start, at).trim();
  };
  const isQuote = (c: string | undefined) => c === '"' || c === "'" || c === "“";
  const value = (depth: number): Loose => {
    if (depth > MAX_DEPTH) fail("嵌套太深");
    space();
    const c = source[at];
    if (c === "{") {
      const out: { [key: string]: Loose } = Object.create(null);
      at += 1;
      for (;;) {
        space();
        if (source[at] === ",") {
          at += 1;
          continue;
        }
        if (source[at] === "}") {
          at += 1;
          return out;
        }
        if (at >= source.length) fail("括号没有配对");
        const key = isQuote(source[at]) ? string() : bare(":,}");
        space();
        if (source[at] !== ":" && source[at] !== "：") fail(`“${key}”后面少了冒号`);
        at += 1;
        out[key] = value(depth + 1);
      }
    }
    if (c === "[") {
      const out: Loose[] = [];
      at += 1;
      for (;;) {
        space();
        if (source[at] === ",") {
          at += 1;
          continue;
        }
        if (source[at] === "]") {
          at += 1;
          return out;
        }
        if (at >= source.length) fail("括号没有配对");
        out.push(value(depth + 1));
      }
    }
    if (isQuote(c)) return string();
    const before = at;
    const text = bare(",]}");
    if (at === before) fail("这里少了内容");
    if (text === "true") return true;
    if (text === "false") return false;
    if (text === "null") return null;
    const number = Number(text);
    return text !== "" && !Number.isNaN(number) ? number : text;
  };
  return value(0);
}
