import type { PDFDocumentProxy } from "pdfjs-dist";

// Wide enough to read small print and figures, small enough that a chat accepts several at once.
const PICTURE_WIDTH_PX = 1400;

/** Draws a page, whether or not it is on screen, and gives it as PNG bytes. */
export async function pagePicture(pdf: PDFDocumentProxy, pageNumber: number): Promise<Uint8Array> {
  const page = await pdf.getPage(pageNumber);
  const viewport = page.getViewport({ scale: PICTURE_WIDTH_PX / page.getViewport({ scale: 1 }).width });
  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  await page.render({ canvas, viewport }).promise;
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error(`${pageNumber} ページを画像にできませんでした`);
  return new Uint8Array(await blob.arrayBuffer());
}
