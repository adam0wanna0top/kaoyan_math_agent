/**
 * 调试用的“笔 / 手指”开关。只在调试构建里出现，正式版里没有这段代码。
 *
 * 两道构建层面的门，缺一道就不出现：
 * 1. 网页包：`PdfPane` 里只在 `import.meta.env.MODE === "debug"` 时引用本组件。
 *    只有 `vite build --mode debug` 打的包里这个条件为真；平常的构建里它被
 *    替换成 `"production" === "debug"`，整段连同本文件一起被删掉。
 * 2. iPad 外壳：只有 Swift 的 Debug 构建（`#if DEBUG`）才在页面地址上带
 *    `debugTools=1`（见 apps/ipad/KaoyanMath/WebShell.swift）。Release 外壳
 *    就算装了调试网页包，这个开关也不出现。
 *
 * 样式写在本文件里，不放进 study.css，正式网页包里连样式也没有。
 */
import type { CSSProperties } from "react";

const BOX: CSSProperties = {
  position: "absolute",
  top: 12,
  left: 14,
  zIndex: 3,
  display: "flex",
  alignItems: "center",
  gap: 2,
  padding: 3,
  borderRadius: "var(--radius-lg)",
  background: "rgba(30, 32, 35, 0.72)",
  color: "#fff",
  fontSize: "var(--text-sm)",
};
const TAG: CSSProperties = { padding: "0 6px", opacity: 0.7 };
const BUTTON: CSSProperties = {
  border: "none",
  background: "transparent",
  color: "inherit",
  padding: "4px 10px",
  borderRadius: "var(--radius-md)",
  font: "inherit",
};
const BUTTON_ON: CSSProperties = { ...BUTTON, background: "var(--st-mark)" };

export type DebugInputMode = "pen" | "finger";

/** iPad 外壳的 Debug 构建会在页面地址上带 `debugTools=1`。 */
export function shellAllowsDebugTools(): boolean {
  return new URLSearchParams(window.location.search).get("debugTools") === "1";
}

export function DebugInputToggle({
  mode,
  onChange,
}: {
  mode: DebugInputMode;
  onChange: (mode: DebugInputMode) => void;
}) {
  return (
    <div style={BOX} role="group" aria-label="调试：触摸当笔还是手指">
      <span style={TAG}>调试</span>
      {(["pen", "finger"] as const).map((value) => (
        <button
          key={value}
          type="button"
          style={mode === value ? BUTTON_ON : BUTTON}
          aria-pressed={mode === value}
          onClick={() => onChange(value)}
        >
          {value === "pen" ? "笔" : "手指"}
        </button>
      ))}
    </div>
  );
}
