import type { PDFDocumentProxy } from "pdfjs-dist";

// Shown about 40 points wide in the library; drawn larger so it stays sharp on a dense screen
// and in a wider pane.
const COVER_WIDTH_PX = 240;

/** The first page as a small JPEG, as an address an <img> can show ("data:image/jpeg;..."). */
export async function coverPicture(pdf: PDFDocumentProxy): Promise<string> {
  const page = await pdf.getPage(1);
  const viewport = page.getViewport({ scale: COVER_WIDTH_PX / page.getViewport({ scale: 1 }).width });
  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  await page.render({ canvas, viewport }).promise;
  return canvas.toDataURL("image/jpeg", 0.8);
}
