import type { PDFDocumentProxy } from "pdfjs-dist";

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
  // Map each character of the joined text back to the text node it came from. Line ends add a
  // space that exists in no node; a match edge there is moved to the end of the text before it.
  const pieces: { node: Text; start: number }[] = [];
  let text = "";
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof Text) {
      pieces.push({ node, start: text.length });
      text += node.data;
    } else if (node instanceof HTMLBRElement) {
      text += " ";
    }
  }

  const locate = (offset: number, isEnd: boolean) => {
    for (let i = pieces.length - 1; i >= 0; i--) {
      const { node, start } = pieces[i];
      const inside = isEnd ? offset > start && offset <= start + node.data.length : offset >= start;
      if (inside && offset - start <= node.data.length) return { node, offset: offset - start };
    }
    return null;
  };

  const ranges: (Range | null)[] = [];
  for (const start of findMatches(text, query)) {
    const from = locate(start, false);
    const to = locate(start + query.length, true);
    if (!from || !to) {
      ranges.push(null);
      continue;
    }
    const range = document.createRange();
    range.setStart(from.node, from.offset);
    range.setEnd(to.node, to.offset);
    ranges.push(range);
  }
  return ranges;
}
