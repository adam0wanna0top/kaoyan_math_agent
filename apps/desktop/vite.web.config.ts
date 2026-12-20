/**
 * iPad port (P0 / V1): build the renderer as a static web bundle that runs
 * without Electron. Mirrors the `renderer` block of electron.vite.config.ts;
 * the entry is index.web.html, which installs the WebSocket bridge first.
 *
 *   pnpm --filter @pi-desktop/desktop exec vite build --config vite.web.config.ts
 */
import { cpSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/**
 * 「上岸」讲义用 pdf.js 显示：中文 PDF 常用的 cMap、标准字体和 wasm 解码器
 * 要和页面放在一起，构建时复制到 `pdfjs/`（见 src/features/study/pdf.ts）。
 */
function copyPdfjsAssets(): Plugin {
  return {
    name: "copy-pdfjs-assets",
    apply: "build",
    writeBundle(options) {
      const outDir = options.dir ?? resolve(__dirname, "dist-web");
      const source = resolve(__dirname, "node_modules/pdfjs-dist");
      for (const folder of ["cmaps", "standard_fonts", "wasm"]) {
        cpSync(resolve(source, folder), resolve(outDir, "pdfjs", folder), { recursive: true });
      }
    },
  };
}

export default defineConfig({
  root: ".",
  base: "./",
  plugins: [react(), tailwindcss(), copyPdfjsAssets()],
  build: {
    outDir: "dist-web",
    emptyOutDir: true,
    minify: "esbuild",
    rollupOptions: {
      input: { index: resolve(__dirname, "index.web.html") },
    },
  },
  resolve: {
    alias: [
      { find: "@renderer", replacement: resolve(__dirname, "src") },
      {
        find: /^@pi-desktop\/i18n\/locales\/([^/]+)$/,
        replacement: resolve(__dirname, "../../packages/i18n/src/locales/$1/index.ts"),
      },
      {
        find: "@pi-desktop/i18n/locale-info",
        replacement: resolve(__dirname, "../../packages/i18n/src/locale-info.ts"),
      },
      { find: "@pi-desktop/i18n", replacement: resolve(__dirname, "../../packages/i18n/src/index.ts") },
    ],
  },
});
