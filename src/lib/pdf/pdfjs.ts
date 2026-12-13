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

export async function loadPdf(data: Uint8Array): Promise<LoadedPdf> {
  const task = getDocument({ data });
  const pdf = await task.promise;
  return { pdf, destroy: () => task.destroy() };
}

export async function readAuthor(pdf: PDFDocumentProxy): Promise<string | null> {
  const { info } = await pdf.getMetadata();
  const author = (info as { Author?: unknown }).Author;
  return typeof author === "string" && author.trim() !== "" ? author.trim() : null;
}
