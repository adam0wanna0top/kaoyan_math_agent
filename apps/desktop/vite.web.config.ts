/**
 * iPad port (P0 / V1): build the renderer as a static web bundle that runs
 * without Electron. Mirrors the `renderer` block of electron.vite.config.ts;
 * the entry is index.web.html, which installs the WebSocket bridge first.
 *
 *   pnpm --filter @pi-desktop/desktop exec vite build --config vite.web.config.ts
 */
import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  root: ".",
  base: "./",
  plugins: [react(), tailwindcss()],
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
