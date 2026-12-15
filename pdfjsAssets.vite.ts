import fs from "node:fs";
import path from "node:path";

import type { Plugin } from "vite";

// What PDF.js loads by name while it reads a PDF, and which the bundler therefore does not
// find by itself:
// - cmaps: the tables that say which character a code in a Japanese (or Chinese, Korean) font
//   stands for. Without them such text is simply left out of the page.
// - standard_fonts: stand-ins for the 14 fonts a PDF may use without carrying them.
// - wasm: the readers for JPEG 2000 and JBIG2 pictures (scanned books) and for color profiles.
// - iccs: the color profiles themselves.
const FOLDERS = ["cmaps", "standard_fonts", "wasm", "iccs"];
/** Where the app finds them, see src/lib/pdf/pdfjs.ts. */
export const PDFJS_ASSETS_PATH = "/pdfjs";

/**
 * Makes those files part of the app, straight from the installed PDF.js, so they are never
 * fetched from the network and no copy of them is kept in this repository.
 */
export function pdfjsAssets(): Plugin {
  const from = path.resolve(import.meta.dirname, "node_modules/pdfjs-dist");
  let outDir = "";
  let building = false;
  return {
    name: "pdfjs-assets",
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
      building = config.command === "build";
    },
    // While developing (and in the end-to-end tests) they are served from where they are.
    configureServer(server) {
      server.middlewares.use(PDFJS_ASSETS_PATH, (request, response, next) => {
        const asked = decodeURIComponent((request.url ?? "").split("?")[0]);
        const file = path.join(from, asked);
        const allowed = FOLDERS.some((folder) => file.startsWith(path.join(from, folder) + path.sep));
        if (!allowed || !fs.existsSync(file) || !fs.statSync(file).isFile()) return next();
        if (file.endsWith(".wasm")) response.setHeader("Content-Type", "application/wasm");
        fs.createReadStream(file).pipe(response);
      });
    },
    // In the built app they are copied next to the rest of it.
    closeBundle() {
      if (!building) return;
      for (const folder of FOLDERS) {
        fs.cpSync(path.join(from, folder), path.join(outDir, PDFJS_ASSETS_PATH, folder), { recursive: true });
      }
    },
  };
}
