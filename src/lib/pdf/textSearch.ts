import type { PDFDocumentProxy } from "pdfjs-dist";

import { mapTextLayer, rangeBetween } from "./textLayerMap";

// The text of a page is built the same way from PDF.js's text content and from the text layer on
// screen (each piece of text, plus a space where a line ends), so "the 3rd match on page 12" means
// the same spot in the results list and in the highlights. Positions saved with translations
// count characters of this text too, so the rule lives only here (and in `mapTextLayer`, for the
// layer on screen).

/** One piece of text as the PDF places it, and where it is in the page's joined text. */
export type TextPiece = {
  start: number;
  end: number;
  /** PDF.js's placement of the piece: [a, b, c, d, x, y]. */
  transform: number[];
  width: number;
  height: number;
  endsLine: boolean;
};

export type PageContent = { text: string; pieces: TextPiece[] };

const contentCache = new WeakMap<PDFDocumentProxy, Map<number, Promise<PageContent>>>();

/** The text of one page with the place of each piece in it. Read once per page of a document. */
export function getPageContent(pdf: PDFDocumentProxy, pageNumber: number): Promise<PageContent> {
  let pages = contentCache.get(pdf);
  if (!pages) {
    pages = new Map();
    contentCache.set(pdf, pages);
  }
  let content = pages.get(pageNumber);
  if (!content) {
    content = (async () => {
      const { items } = await (await pdf.getPage(pageNumber)).getTextContent();
      let text = "";
      const pieces: TextPiece[] = [];
      for (const item of items) {
        if (!("str" in item)) continue;
        const start = text.length;
        text += item.str;
        pieces.push({ start, end: text.length, transform: item.transform as number[], width: item.width, height: item.height, endsLine: item.hasEOL });
        if (item.hasEOL) text += " ";
      }
      return { text, pieces };
    })();
    pages.set(pageNumber, content);
    // A failed read is not kept, so the page can be tried again.
    content.catch(() => pages.delete(pageNumber));
  }
  return content;
}

/** The searchable text of one page. */
export async function getPageText(pdf: PDFDocumentProxy, pageNumber: number): Promise<string> {
  return (await getPageContent(pdf, pageNumber)).text;
}

/** Start positions of every match, ignoring upper and lower case. */
export function findMatches(text: string, query: string): number[] {
  const needle = sameCase(query);
  if (needle === "") return [];
  const haystack = sameCase(text);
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
 * Lower case, with every character still at its own position. A few letters turn into two when
 * lowered ("İ"), which would shift every match after them; those are left as they are.
 */
function sameCase(text: string): string {
  const lower = text.toLowerCase();
  if (lower.length === text.length) return lower;
  let out = "";
  for (const ch of text) {
    const l = ch.toLowerCase();
    out += l.length === ch.length ? l : ch;
  }
  return out;
}

/**
 * Ranges over the text layer's text for every match, in the same order as `findMatches`.
 * An entry is `null` when a match cannot be placed, so the numbering still lines up.
 */
export function findRangesInTextLayer(container: HTMLElement, query: string): (Range | null)[] {
  const map = mapTextLayer(container);
  return findMatches(map.text, query).map((start) => rangeBetween(map, start, start + query.length));
}
