import path from "node:path";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

import { pdfjsAssets } from "../../../pdfjsAssets.vite.ts";

const here = import.meta.dirname;
export const HARNESS_PORT = 5199;
export const FAKE_OLLAMA_PORT = 11435;

// Serves the real app for the end-to-end tests, with the parts that need the Mac app swapped for
// stand-ins: the Rust commands and events, files dragged onto the window, the system dialogs, the link opener and the clipboard.
export default defineConfig({
  root: here,
  plugins: [react(), tailwindcss(), pdfjsAssets()],
  resolve: {
    alias: {
      "@tauri-apps/api/core": path.join(here, "tauriMock.ts"),
      "@tauri-apps/api/event": path.join(here, "eventMock.ts"),
      "@tauri-apps/api/webview": path.join(here, "webviewMock.ts"),
      "@tauri-apps/plugin-dialog": path.join(here, "dialogMock.ts"),
      "@tauri-apps/plugin-opener": path.join(here, "openerMock.ts"),
      "@tauri-apps/plugin-clipboard-manager": path.join(here, "clipboardMock.ts"),
      "@tauri-apps/api/image": path.join(here, "imageMock.ts"),
      "@": path.resolve(here, "../../../src"),
    },
  },
  define: {
    "import.meta.env.VITE_OLLAMA_URL": JSON.stringify(`http://127.0.0.1:${FAKE_OLLAMA_PORT}`),
  },
  server: { port: HARNESS_PORT, strictPort: true },
});
