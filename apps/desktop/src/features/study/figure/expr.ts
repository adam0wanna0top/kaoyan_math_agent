/**
 * 图里的算式：把老师写的 `x^3/(x-1)^2`、`f'(t)`、`int(sqrt(x),x,0,4)` 编译成函数。
 *
 * 只认数、名字、四则、乘方、比较和下面列出的函数，不执行任何代码，
 * 所以模型写什么都只会得到一个数或一个报错。写法放宽：省略乘号、LaTeX 的
 * `\frac`、`\sqrt`、`\pi`、上标 ² ³ 都认。
 */

export type Env = Record<string, number>;
export type Fn = (env: Env) => number;
export type UserFn = { params: string[]; body: Fn };
export type Scope = { vars: ReadonlySet<string>; fns: ReadonlyMap<string, UserFn> };

export class ExprError extends Error {}

const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E, inf: Number.POSITIVE_INFINITY };

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan,
  cot: (x) => 1 / Math.tan(x), sec: (x) => 1 / Math.cos(x), csc: (x) => 1 / Math.sin(x),
  asin: Math.asin, acos: Math.acos, atan: Math.atan,
  arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan,
  atan2: Math.atan2,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  exp: Math.exp, ln: Math.log, log: Math.log, lg: Math.log10, log10: Math.log10, log2: Math.log2,
  sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, sign: Math.sign,
  floor: Math.floor, ceil: Math.ceil, round: Math.round,
  min: Math.min, max: Math.max, hypot: Math.hypot,
  pow: (a, b) => a ** b, mod: (a, b) => a - b * Math.floor(a / b),
  deg: (x) => (x * 180) / Math.PI, rad: (x) => (x * Math.PI) / 180,
};
const SPECIAL = new Set(["diff", "int", "root", "if"]);

/** `x_{0}`、`x_0` 和 `x0` 当成同一个名字；希腊字母换成拼写。 */
export function plainName(name: string): string {
  return greek(name.trim().replace(/^\\/, "")).replace(/[_{}\s$]/g, "");
}

const GREEK: Record<string, string> = {
  α: "alpha", β: "beta", γ: "gamma", δ: "delta", ε: "epsilon", θ: "theta", λ: "lambda", μ: "mu",
  ξ: "xi", π: "pi", ρ: "rho", σ: "sigma", τ: "tau", φ: "phi", ϕ: "phi", ψ: "psi", ω: "omega",
};
function greek(text: string): string {
  return text.replace(/[α-ωϕ]/g, (c) => GREEK[c] ?? c);
}

function normalize(source: string): string {
  let text = source.replace(/\$/g, "").replace(/\\(left|right|,|;|!|displaystyle)/g, "").replace(/\\[td]frac/g, "\\frac");
  for (let i = 0; i < 8 && /\\(frac|sqrt)/.test(text); i += 1) {
    text = text
      .replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, "(($1)/($2))")
      .replace(/\\frac\s*(\d)\s*(\d)/g, "($1/$2)")
      .replace(/\\sqrt\s*\[3\]\s*\{([^{}]*)\}/g, "cbrt($1)")
      .replace(/\\sqrt\s*\{([^{}]*)\}/g, "sqrt($1)");
  }
  text = text
    .replace(/\\(cdot|times)/g, "*").replace(/\\leq?(?![a-z])/g, "<=").replace(/\\geq?(?![a-z])/g, ">=")
    .replace(/_\{([^{}]*)\}/g, "$1").replace(/([\p{L}\d])_(?=[\p{L}\d])/gu, "$1")
    .replace(/\\/g, " ").replace(/\{/g, "(").replace(/\}/g, ")")
    .replace(/[×·⋅∙]/g, "*").replace(/÷/g, "/").replace(/[−–—]/g, "-").replace(/（/g, "(").replace(/）/g, ")").replace(/，/g, ",")
    .replace(/²/g, "^2").replace(/³/g, "^3").replace(/≤/g, "<=").replace(/≥/g, ">=").replace(/≠/g, "!=")
    .replace(/[′’]/g, "'").replace(/√/g, " sqrt ").replace(/∞/g, " inf ").replace(/\*\*/g, "^");
  return greek(text);
}

type Token = { kind: "num"; value: number } | { kind: "name"; text: string } | { kind: "op"; text: string };
const TOKEN_RE = /\s*(?:(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+)|(\p{L}[\p{L}\d]*)|(<=|>=|==|!=|&&|\|\||[-+*/^(),<>=|']))/uy;

function tokenize(source: string): Token[] {
  const text = normalize(source).trim();
  const tokens: Token[] = [];
  TOKEN_RE.lastIndex = 0;
  while (TOKEN_RE.lastIndex < text.length) {
    const at = TOKEN_RE.lastIndex;
    const match = TOKEN_RE.exec(text);
    if (!match) throw new ExprError(`算式“${source}”第 ${at + 1} 个字符读不懂`);
    if (match[1] !== undefined) tokens.push({ kind: "num", value: Number(match[1]) });
    else if (match[2] !== undefined) tokens.push({ kind: "name", text: match[2] });
    else tokens.push({ kind: "op", text: match[3] });
  }
  if (!tokens.length) throw new ExprError("算式是空的");
  return tokens;
}

/** 在 env 里临时把 name 设成 value 再求值，之后还原。 */
function withVar(env: Env, name: string, value: number, body: Fn): number {
  const had = Object.hasOwn(env, name);
  const old = env[name];
  env[name] = value;
  const result = body(env);
  if (had) env[name] = old;
  else delete env[name];
  return result;
}

export function derivative(f: (x: number) => number, x: number, order = 1): number {
  if (order === 2) {
    const h = 1e-3 * Math.max(1, Math.abs(x));
    return (f(x + h) - 2 * f(x) + f(x - h)) / (h * h);
  }
  const h = 1e-4 * Math.max(1, Math.abs(x));
  return (8 * (f(x + h) - f(x - h)) - (f(x + 2 * h) - f(x - 2 * h))) / (12 * h);
}

/**
 * 积分、求根要反复代值，套在一起时计算量一层乘一两百倍。老师写出四层积分时，不设上限会把
 * 应用算死，而且图跟着对话存，重开讲义还会再死一次。所以每算一帧给一个总量，用完就都返回 NaN。
 */
const LIMIT = 6_000_000;
const MAX_NEST = 3;
let left = LIMIT;
let nest = 0;
let spent = false;

/** 在一份计算量里做完 work；tooHeavy 表示没够用，结果不能信。 */
export function withinBudget<T>(work: () => T): { result: T; tooHeavy: boolean } {
  left = LIMIT;
  nest = 0;
  spent = false;
  const result = work();
  const tooHeavy = spent;
  left = LIMIT;
  spent = false;
  return { result, tooHeavy };
}

/** 登记要代 count 次值；不够用或套得太深时返回 false。 */
function afford(count: number): boolean {
  left -= count;
  if (left >= 0 && nest < MAX_NEST) return true;
  spent = true;
  return false;
}

const GAUSS = [[0, 0.5688888888888889], [0.5384693101056831, 0.47862867049936647], [-0.5384693101056831, 0.47862867049936647], [0.906179845938664, 0.23692688505618908], [-0.906179845938664, 0.23692688505618908]];
export function integral(f: (x: number) => number, a: number, b: number): number {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return Number.NaN;
  // 套在里面的那层取粗一点，看图足够准。
  const panels = nest ? 12 : 40;
  if (!afford(panels * GAUSS.length)) return Number.NaN;
  nest += 1;
  const h = (b - a) / panels;
  let sum = 0;
  for (let i = 0; i < panels; i += 1) {
    const mid = a + (i + 0.5) * h;
    for (const [x, w] of GAUSS) sum += w * f(mid + (x * h) / 2);
  }
  nest -= 1;
  return (sum * h) / 2;
}

export function findRoot(f: (x: number) => number, a: number, b: number): number {
  if (!afford(260)) return Number.NaN;
  nest += 1;
  const root = scanRoot(f, a, b);
  nest -= 1;
  return root;
}

function scanRoot(f: (x: number) => number, a: number, b: number): number {
  const steps = 200;
  let x0 = a;
  let y0 = f(a);
  if (y0 === 0) return a;
  for (let i = 1; i <= steps; i += 1) {
    const x1 = a + ((b - a) * i) / steps;
    const y1 = f(x1);
    if (y1 === 0) return x1;
    if (y0 * y1 < 0) {
      let lo = x0;
      let hi = x1;
      for (let k = 0; k < 60; k += 1) {
        const mid = (lo + hi) / 2;
        if (f(mid) * y0 > 0) lo = mid;
        else hi = mid;
      }
      return (lo + hi) / 2;
    }
    x0 = x1;
    y0 = y1;
  }
  return Number.NaN;
}

class Parser {
  tokens: Token[];
  scope: Scope;
  source: string;
  at = 0;
  absDepth = 0;
  /** 只在 diff / int / root 里有效的变量名。 */
  bound: string[] = [];

  constructor(source: string, scope: Scope) {
    this.source = source;
    this.scope = scope;
    this.tokens = tokenize(source);
  }

  fail(reason: string): never {
    throw new ExprError(`算式“${this.source}”${reason}`);
  }
  isOp(text: string, offset = 0): boolean {
    const token = this.tokens[this.at + offset];
    return token?.kind === "op" && token.text === text;
  }
  take(text: string): boolean {
    if (!this.isOp(text)) return false;
    this.at += 1;
    return true;
  }
  expect(text: string): void {
    if (!this.take(text)) this.fail(`少了“${text}”`);
  }

  parse(): Fn {
    const fn = this.logic();
    if (this.at < this.tokens.length) this.fail("后面有多余的内容");
    return fn;
  }

  logic(): Fn {
    let left = this.compare();
    for (;;) {
      const a = left;
      if (this.take("&&") || this.takeWord("and")) {
        const b = this.compare();
        left = (env) => (a(env) && b(env) ? 1 : 0);
      } else if (this.take("||") || this.takeWord("or")) {
        const b = this.compare();
        left = (env) => (a(env) || b(env) ? 1 : 0);
      } else return left;
    }
  }
  takeWord(word: string): boolean {
    const token = this.tokens[this.at];
    if (token?.kind !== "name" || token.text !== word) return false;
    this.at += 1;
    return true;
  }

  compare(): Fn {
    const first = this.sum();
    const parts: { op: string; rhs: Fn }[] = [];
    for (;;) {
      const op = ["<=", ">=", "==", "!=", "<", ">", "="].find((item) => this.isOp(item));
      if (!op) break;
      this.at += 1;
      parts.push({ op, rhs: this.sum() });
    }
    if (!parts.length) return first;
    return (env) => {
      let a = first(env);
      for (const { op, rhs } of parts) {
        const b = rhs(env);
        const ok = op === "<" ? a < b : op === ">" ? a > b : op === "<=" ? a <= b + 1e-9 : op === ">=" ? a >= b - 1e-9
          : op === "!=" ? Math.abs(a - b) > 1e-6 : Math.abs(a - b) <= 1e-6;
        if (!ok) return 0;
        a = b;
      }
      return 1;
    };
  }

  sum(): Fn {
    let left = this.product();
    for (;;) {
      const a = left;
      if (this.take("+")) {
        const b = this.product();
        left = (env) => a(env) + b(env);
      } else if (this.take("-")) {
        const b = this.product();
        left = (env) => a(env) - b(env);
      } else return left;
    }
  }

  /** 后面直接跟着数、名字或括号，就是省略了乘号。 */
  startsFactor(): boolean {
    const token = this.tokens[this.at];
    if (!token) return false;
    if (token.kind === "name") return token.text !== "and" && token.text !== "or";
    if (token.kind === "num") return true;
    return token.text === "(" || (token.text === "|" && this.absDepth === 0);
  }

  product(): Fn {
    let left = this.unary();
    for (;;) {
      const a = left;
      if (this.take("*")) {
        const b = this.unary();
        left = (env) => a(env) * b(env);
      } else if (this.take("/")) {
        const b = this.unary();
        left = (env) => a(env) / b(env);
      } else if (this.startsFactor()) {
        const b = this.power();
        left = (env) => a(env) * b(env);
      } else return left;
    }
  }

  unary(): Fn {
    if (this.take("-")) {
      const a = this.unary();
      return (env) => -a(env);
    }
    if (this.take("+")) return this.unary();
    return this.power();
  }

  power(): Fn {
    const base = this.primary();
    if (!this.take("^")) return base;
    const exponent = this.unary();
    return (env) => base(env) ** exponent(env);
  }

  primary(): Fn {
    const token = this.tokens[this.at];
    if (!token) return this.fail("没写完");
    this.at += 1;
    if (token.kind === "num") {
      const { value } = token;
      return () => value;
    }
    if (token.kind === "op") {
      if (token.text === "(") {
        const saved = this.absDepth;
        this.absDepth = 0;
        const inner = this.logic();
        this.absDepth = saved;
        this.expect(")");
        return inner;
      }
      if (token.text === "|") {
        this.absDepth += 1;
        const inner = this.sum();
        this.expect("|");
        this.absDepth -= 1;
        return (env) => Math.abs(inner(env));
      }
      return this.fail(`里的“${token.text}”位置不对`);
    }
    return this.name(token.text);
  }

  known(name: string): boolean {
    return this.bound.includes(name) || this.scope.vars.has(name) || this.scope.fns.has(name)
      || Object.hasOwn(FUNCTIONS, name) || Object.hasOwn(CONSTANTS, name) || SPECIAL.has(name);
  }

  name(text: string): Fn {
    if (!this.known(text)) {
      // `xy`、`2ax`、`xsin(x)`：按已知的名字从长到短切开，中间当乘号。
      for (let cut = text.length - 1; cut > 0; cut -= 1) {
        const head = text.slice(0, cut);
        const rest = text.slice(cut);
        if (!this.known(head) || Object.hasOwn(FUNCTIONS, head)) continue;
        this.at -= 1;
        this.tokens.splice(this.at, 1, { kind: "name", text: head }, /^\d/.test(rest) ? { kind: "num", value: Number(rest) } : { kind: "name", text: rest });
        this.at += 1;
        return this.name(head);
      }
      return this.fail(`里不认识“${text}”`);
    }
    if (this.bound.includes(text) || this.scope.vars.has(text)) return (env) => env[text];
    if (SPECIAL.has(text)) return this.special(text);
    const user = this.scope.fns.get(text);
    if (user) return this.userCall(text, user);
    if (Object.hasOwn(FUNCTIONS, text)) return this.builtinCall(text);
    const value = CONSTANTS[text];
    return () => value;
  }

  args(): Fn[] {
    this.expect("(");
    const saved = this.absDepth;
    this.absDepth = 0;
    const list = [this.logic()];
    while (this.take(",")) list.push(this.logic());
    this.absDepth = saved;
    this.expect(")");
    return list;
  }

  builtinCall(name: string): Fn {
    const f = FUNCTIONS[name];
    // sin^2(x)
    let exponent: Fn | null = null;
    if (this.take("^")) exponent = this.primary();
    const args = this.isOp("(") ? this.args() : [this.bareArgument()];
    const [a, b] = args;
    let call: Fn;
    if (args.length === 1) call = (env) => f(a(env));
    else if (args.length === 2) call = name === "log" ? (env) => Math.log(b(env)) / Math.log(a(env)) : (env) => f(a(env), b(env));
    else call = (env) => f(...args.map((arg) => arg(env)));
    if (!exponent) return call;
    const power = exponent;
    return (env) => call(env) ** power(env);
  }

  /** `ln x`、`sin 2x`：没写括号时，取到下一个运算符或函数为止。 */
  bareArgument(): Fn {
    let left = this.isOp("-") ? this.unary() : this.power();
    for (;;) {
      const token = this.tokens[this.at];
      if (!token || token.kind === "op" || (token.kind === "name" && (Object.hasOwn(FUNCTIONS, token.text) || this.scope.fns.has(token.text)))) return left;
      if (!this.startsFactor()) return left;
      const a = left;
      const b = this.power();
      left = (env) => a(env) * b(env);
    }
  }

  userCall(name: string, user: UserFn): Fn {
    let primes = 0;
    while (this.take("'")) primes += 1;
    if (!this.isOp("(")) {
      // 没写括号：按同名变量代入，f 就是 f(x)。
      const missing = user.params.find((param) => !this.bound.includes(param) && !this.scope.vars.has(param));
      if (missing || primes) return this.fail(`里的“${name}”后面要写括号`);
      return user.body;
    }
    const args = this.args();
    if (args.length !== user.params.length) return this.fail(`里的“${name}”要 ${user.params.length} 个数`);
    if (primes > 2) return this.fail("只能算到二阶导数");
    const [param] = user.params;
    if (primes) return (env) => derivative((x) => withVar(env, param, x, user.body), args[0](env), primes);
    if (args.length === 1) return (env) => withVar(env, param, args[0](env), user.body);
    return (env) => {
      const values = args.map((arg) => arg(env));
      const call = (i: number): Fn => i === values.length ? user.body : (inner) => withVar(inner, user.params[i], values[i], call(i + 1));
      return call(0)(env);
    };
  }

  /** diff(式子, x[, 阶数])、int(式子, x, a, b)、root(式子, x, a, b)、if(条件, a, b)。 */
  special(name: string): Fn {
    if (name === "if") {
      const [test, yes, no] = this.args();
      if (!yes) return this.fail("里的 if 要写成 if(条件, 值, 否则的值)");
      return (env) => (test(env) ? yes(env) : no ? no(env) : Number.NaN);
    }
    this.expect("(");
    const variable = this.findBoundName();
    this.bound.push(variable.name);
    const body = this.logic();
    this.bound.pop();
    const rest: Fn[] = [];
    if (variable.explicit) {
      this.expect(",");
      this.at += 1;
    }
    while (this.take(",")) rest.push(this.logic());
    this.expect(")");
    const along = (env: Env) => (x: number) => withVar(env, variable.name, x, body);
    if (name === "diff") {
      return (env) => derivative(along(env), env[variable.name], rest[0] ? Math.round(rest[0](env)) : 1);
    }
    const [a, b] = rest;
    if (!b) return this.fail(`里的 ${name} 要写上从哪到哪`);
    return name === "int" ? (env) => integral(along(env), a(env), b(env)) : (env) => findRoot(along(env), a(env), b(env));
  }

  findBoundName(): { name: string; explicit: boolean } {
    let depth = 0;
    for (let i = this.at; i < this.tokens.length; i += 1) {
      const token = this.tokens[i];
      if (token.kind !== "op") continue;
      if (token.text === "(") depth += 1;
      else if (token.text === ")") {
        if (depth === 0) break;
        depth -= 1;
      } else if (token.text === "," && depth === 0) {
        const next = this.tokens[i + 1];
        const after = this.tokens[i + 2];
        if (next?.kind === "name" && after?.kind === "op" && (after.text === "," || after.text === ")")) return { name: next.text, explicit: true };
        break;
      }
    }
    return { name: "x", explicit: false };
  }
}

export function compileExpr(source: string | number, scope: Scope): Fn {
  if (typeof source === "number") return () => source;
  if (typeof source !== "string") throw new ExprError("算式要写成文字或数");
  return new Parser(source, scope).parse();
}
