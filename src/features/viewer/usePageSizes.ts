import { useEffect, useState } from "react";

import type { PDFDocumentProxy } from "@/lib/pdf/pdfjs";

export type PageSize = { width: number; height: number };

// Shared by the viewer and the thumbnail list, so a document's pages are measured once.
const cache = new WeakMap<PDFDocumentProxy, Promise<PageSize[]>>();

function loadPageSizes(pdf: PDFDocumentProxy): Promise<PageSize[]> {
  let sizes = cache.get(pdf);
  if (!sizes) {
    const pageNumbers = Array.from({ length: pdf.numPages }, (_, i) => i + 1);
    const sizeOf = async (n: number) => {
      const { width, height } = (await pdf.getPage(n)).getViewport({ scale: 1 });
      return { width, height };
    };
    sizes = Promise.all(pageNumbers.map(sizeOf)).catch(async () => {
      // A broken page still gets a box (and shows its own error when drawn), so fall back to
      // the first page's size for every page rather than blocking the whole view.
      const first = await sizeOf(1);
      return pageNumbers.map(() => first);
    });
    cache.set(pdf, sizes);
  }
  return sizes;
}

/**
 * The size of every page at scale 1, in page order.
 * Continuous scroll needs these up front so pages that are not drawn yet still take their real
 * space, and the scroll position does not jump as pages are drawn.
 */
export function usePageSizes(pdf: PDFDocumentProxy): PageSize[] | null {
  const [sizes, setSizes] = useState<PageSize[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    setSizes(null);
    void loadPageSizes(pdf).then((result) => {
      if (!cancelled) setSizes(result);
    });
    return () => {
      cancelled = true;
    };
  }, [pdf]);

  return sizes;
}
