import type { PDFDocumentProxy } from "pdfjs-dist";

import { mapTextLayer, rangeBetween } from "./textLayerMap";

// The text of a page is built the same way from PDF.js's text content and from the text layer on
// screen (each piece of text, plus a space where a line ends), so "the 3rd match on page 12" means
// the same spot in the results list and in the highlights.

const pageTextCache = new WeakMap<PDFDocumentProxy, Map<number, Promise<string>>>();

/** The searchable text of one page. Cached per document. */
export function getPageText(pdf: PDFDocumentProxy, pageNumber: number): Promise<string> {
  let pages = pageTextCache.get(pdf);
  if (!pages) {
    pages = new Map();
    pageTextCache.set(pdf, pages);
  }
  let text = pages.get(pageNumber);
  if (!text) {
    text = (async () => {
      const content = await (await pdf.getPage(pageNumber)).getTextContent();
      let result = "";
      for (const item of content.items) {
        if (!("str" in item)) continue;
        result += item.str;
        if (item.hasEOL) result += " ";
      }
      return result;
    })();
    pages.set(pageNumber, text);
  }
  return text;
}

/** Start positions of every match, ignoring upper and lower case. */
export function findMatches(text: string, query: string): number[] {
  const needle = query.toLowerCase();
  if (needle === "") return [];
  const haystack = text.toLowerCase();
  const starts: number[] = [];
  let from = 0;
  for (;;) {
    const at = haystack.indexOf(needle, from);
    if (at === -1) return starts;
    starts.push(at);
    from = at + needle.length;
  }
}

/**
 * Ranges over the text layer's text for every match, in the same order as `findMatches`.
 * An entry is `null` when a match cannot be placed, so the numbering still lines up.
 */
export function findRangesInTextLayer(container: HTMLElement, query: string): (Range | null)[] {
  const map = mapTextLayer(container);
  return findMatches(map.text, query).map((start) => rangeBetween(map, start, start + query.length));
}
