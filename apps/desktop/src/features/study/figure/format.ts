/** 图上和图下面的文字：数怎么写，标签里的上下标怎么拆。 */

/** 数写成两位小数以内，整数不带小数点；负号用 −。 */
export function tidy(value: number, digits = 2): string {
  if (!Number.isFinite(value)) return "—";
  const size = Math.abs(value);
  if (size >= 1e5) return value.toExponential(1).replace("-", "−");
  const near = Math.round(value);
  const text = Math.abs(value - near) < 0.5 * 10 ** -(digits + 1) ? String(near) : value.toFixed(digits);
  return text === "-0" || Number(text) === 0 ? "0" : text.replace("-", "−");
}

const SYMBOLS: Record<string, string> = {
  pi: "π", theta: "θ", phi: "φ", varphi: "φ", alpha: "α", beta: "β", gamma: "γ", lambda: "λ", mu: "μ", xi: "ξ", rho: "ρ",
  sigma: "σ", omega: "ω", delta: "δ", Delta: "Δ", cdot: "·", times: "×", le: "≤", leq: "≤", ge: "≥", geq: "≥", ne: "≠",
  to: "→", infty: "∞", parallel: "∥", perp: "⊥", angle: "∠", circ: "°", approx: "≈", prime: "′",
};

/** 把标签里顺手写的 LaTeX 换成能直接画出来的字符，保留 `_`、`^` 给下一步拆。 */
export function plainMath(text: string): string {
  let out = text.replace(/\$/g, "").replace(/\\\(|\\\)/g, "").replace(/\\(left|right|,|;|!|displaystyle|quad)/g, " ").replace(/\\[td]frac/g, "\\frac");
  for (let i = 0; i < 6 && /\\(frac|sqrt)/.test(out); i += 1) {
    out = out.replace(/\\sqrt\s*\{([^{}]*)\}/g, (_, a: string) => (a.length > 1 && !/^\d+$/.test(a) ? `√(${a})` : `√${a}`))
      .replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, (_, a: string, b: string) => `${wrap(a)}/${wrap(b)}`);
  }
  out = out.replace(/\\(?:text|mathrm|mathbf|vec|boldsymbol)\s*\{([^{}]*)\}/g, "$1").replace(/\\([A-Za-z]+)\s?/g, (_, name: string) => SYMBOLS[name] ?? name);
  return out
    .replace(/sqrt\(([^()]*)\)/g, (_, a: string) => (/^\w+$/.test(a) ? `√${a}` : `√(${a})`))
    .replace(/\bpi\b/g, "π").replace(/\btheta\b/g, "θ").replace(/(\d|\))\s*\*\s*(?=[A-Za-zπ√(])/g, "$1").replace(/\*/g, "·")
    .replace(/<=/g, "≤").replace(/>=/g, "≥").replace(/(^|[^A-Za-z])-/g, "$1−").replace(/\s{2,}/g, " ").trim();
}
function wrap(text: string): string {
  return /[+\-−\s]/.test(text.trim()) ? `(${text.trim()})` : text.trim();
}

export type TextRun = { text: string; shift: "none" | "sub" | "sup" };

/** 拆成正常、下标、上标几段：`C_1`、`x_{0}`、`y=x^2`；`A1` 这种点名也当下标，偏导 `z_xx` 的几个字母都是下标。 */
export function textRuns(text: string): TextRun[] {
  const source = /^[A-Z]\d$/.test(text) ? `${text[0]}_${text[1]}` : text;
  const runs: TextRun[] = [];
  const push = (value: string, shift: TextRun["shift"]) => {
    if (!value) return;
    const last = runs.at(-1);
    if (last && last.shift === shift) last.text += value;
    else runs.push({ text: value, shift });
  };
  const re = /_([xyz]{2,3})(?![A-Za-z])|([_^])(?:\{([^{}]*)\}|\(([^()]*)\)|([−-]?[\dA-Za-zα-ω]))/g;
  let at = 0;
  for (let match = re.exec(source); match; match = re.exec(source)) {
    push(source.slice(at, match.index), "none");
    push(match[1] ?? match[3] ?? match[4] ?? match[5], match[2] === "^" ? "sup" : "sub");
    at = re.lastIndex;
  }
  push(source.slice(at), "none");
  return runs;
}

/** 过 p、法向量是 n 的切线或切平面的方程；n 的最后一个分量是 −1。 */
export function equationText(p: number[], n: number[]): string {
  if (![...p, ...n].every(Number.isFinite)) return "";
  const terms = (list: [number, string][]) => {
    let out = "";
    for (const [value, name] of list) {
      const size = tidy(Math.abs(value));
      if (size === "0") continue;
      out += `${out ? (value < 0 ? " − " : " + ") : value < 0 ? "−" : ""}${size === "1" && name ? "" : size}${name}`;
    }
    return out || "0";
  };
  if (n.length === 3 && [n[0], n[1]].every((v) => tidy(Math.abs(v)) === "0")) return `切平面 z = ${terms([[p[2], ""]])}`;
  if (n.length === 2) return `切线 y = ${terms([[n[0], "x"], [p[1] - n[0] * p[0], ""]])}`;
  return `切平面 ${terms([[n[0], "x"], [n[1], "y"], [-1, "z"]])} = ${terms([[n[0] * p[0] + n[1] * p[1] - p[2], ""]])}`;
}

const CJK = /[\u2E80-\u9FFF\uFF00-\uFFEF]/;

/** 估一下这段字有多宽，摆标签时用；不需要很准。 */
export function textWidth(text: string, size: number): number {
  let width = 0;
  for (const run of textRuns(text)) {
    const scale = run.shift === "none" ? size : size * 0.68;
    for (const c of run.text) width += scale * (CJK.test(c) ? 1 : /[il.,()' ]/.test(c) ? 0.33 : 0.56);
  }
  return width;
}
