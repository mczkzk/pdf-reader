import { useEffect, useState } from "react";

import type { PDFDocumentProxy } from "./pdfjs";

/**
 * The page numbers printed in the book, in page order, when they differ from counting the PDF's
 * pages from 1: front matter numbered i, ii, iii, or the text starting at 1 after a cover and a
 * preface. These are the numbers a contents page, an index or a citation gives. Null when the
 * PDF names none, or names what counting gives anyway.
 */
export async function loadPageLabels(pdf: PDFDocumentProxy): Promise<string[] | null> {
  const labels = await pdf.getPageLabels().catch(() => null);
  if (labels === null || labels.every((label, index) => label === String(index + 1))) return null;
  return labels;
}

/** The first page with this printed number, however its letters are cased. Null if there is none. */
export function pageWithLabel(labels: string[], text: string): number | null {
  const wanted = text.trim().toLowerCase();
  if (wanted === "") return null;
  const index = labels.findIndex((label) => label.toLowerCase() === wanted);
  return index < 0 ? null : index + 1;
}

export function usePageLabels(pdf: PDFDocumentProxy): string[] | null {
  const [labels, setLabels] = useState<string[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    setLabels(null);
    void loadPageLabels(pdf).then((loaded) => !cancelled && setLabels(loaded));
    return () => {
      cancelled = true;
    };
  }, [pdf]);
  return labels;
}
