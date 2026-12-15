import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from "pdfjs-dist";

export { TextLayer } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

// PDF.js parses files in a web worker so large PDFs do not freeze the window.
// The worker is bundled with the app, so nothing is fetched from the network.
GlobalWorkerOptions.workerSrc = workerUrl;

export type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";

export type LoadedPdf = {
  pdf: PDFDocumentProxy;
  destroy: () => Promise<void>;
};

// Files PDF.js asks for by name while reading: character tables for Japanese fonts, stand-in
// fonts, picture decoders, color profiles. They are part of the app (see pdfjsAssets.vite.ts),
// so nothing comes from the network. Full addresses, because the worker asks for them too.
const asset = (folder: string) => new URL(`/pdfjs/${folder}/`, window.location.href).href;

export async function loadPdf(data: Uint8Array): Promise<LoadedPdf> {
  const task = getDocument({
    data,
    cMapUrl: asset("cmaps"),
    cMapPacked: true,
    standardFontDataUrl: asset("standard_fonts"),
    wasmUrl: asset("wasm"),
    iccUrl: asset("iccs"),
  });
  const pdf = await task.promise;
  return { pdf, destroy: () => task.destroy() };
}

/**
 * What the PDF says about itself. `title` is `null` when it has none worth showing: the field is
 * often empty, or left over from the tool that made the file ("Microsoft Word - draft.docx").
 */
export async function readBookInfo(pdf: PDFDocumentProxy): Promise<{ title: string | null; author: string | null }> {
  const { info } = await pdf.getMetadata();
  const text = (value: unknown) => (typeof value === "string" && value.trim() !== "" ? value.trim() : null);
  const { Title, Author } = info as { Title?: unknown; Author?: unknown };
  const title = text(Title);
  const leftover = title !== null && (/\.(pdf|docx?|indd|tex|dvi|ps|pptx?)$/i.test(title) || /^(untitled|microsoft word)/i.test(title));
  return { title: leftover ? null : title, author: text(Author) };
}
