import type { PDFDocumentProxy } from "pdfjs-dist";

export type OutlineItem = {
  /** Unique within one outline, so the tree can remember which entries are open. */
  id: string;
  title: string;
  /** 1-based. `null` when the entry points nowhere in this file, for example a web link. */
  pageNumber: number | null;
  /** Whether the PDF asks for this entry to start opened. */
  initiallyOpen: boolean;
  children: OutlineItem[];
};

type RawOutlineItem = Awaited<ReturnType<PDFDocumentProxy["getOutline"]>>[number];

/** The PDF's table of contents with each entry's page number worked out. Empty when it has none. */
export async function loadOutline(pdf: PDFDocumentProxy): Promise<OutlineItem[]> {
  const raw = await pdf.getOutline();
  if (!raw) return [];
  return Promise.all(raw.map((item, i) => toOutlineItem(pdf, item, String(i))));
}

async function toOutlineItem(pdf: PDFDocumentProxy, item: RawOutlineItem, id: string): Promise<OutlineItem> {
  const [pageNumber, children] = await Promise.all([
    resolvePageNumber(pdf, item.dest),
    Promise.all((item.items as RawOutlineItem[]).map((child, i) => toOutlineItem(pdf, child, `${id}.${i}`))),
  ]);
  return {
    id,
    title: item.title,
    pageNumber,
    // In the PDF format a positive count means the entry is shown opened.
    initiallyOpen: (item.count ?? 0) > 0,
    children,
  };
}

/**
 * The 1-based page a PDF destination points to, or `null` when it cannot be worked out.
 * Used by both the table of contents and links inside pages.
 */
export async function resolvePageNumber(pdf: PDFDocumentProxy, dest: unknown): Promise<number | null> {
  try {
    // A destination is either a name to look up, or a list whose first value says which page.
    const explicit = typeof dest === "string" ? await pdf.getDestination(dest) : Array.isArray(dest) ? dest : null;
    const target: unknown = explicit?.[0];
    if (isPageReference(target)) return (await pdf.getPageIndex(target)) + 1;
    // Some files give the page as a 0-based number instead of a reference.
    if (typeof target === "number" && Number.isInteger(target) && target >= 0 && target < pdf.numPages) {
      return target + 1;
    }
    return null;
  } catch {
    // A broken entry should not hide the rest of the table of contents.
    return null;
  }
}

function isPageReference(value: unknown): value is { num: number; gen: number } {
  return typeof value === "object" && value !== null && "num" in value && "gen" in value;
}

/** The title of the last table of contents entry that starts on or before `pageNumber`. */
export function sectionTitleAt(items: OutlineItem[], pageNumber: number): string | null {
  let title: string | null = null;
  const visit = (list: OutlineItem[]) => {
    for (const item of list) {
      if (item.pageNumber !== null && item.pageNumber <= pageNumber) title = item.title;
      visit(item.children);
    }
  };
  visit(items);
  return title;
}

export type Chapter = { title: string; firstPage: number; lastPage: number };

// A top level entry longer than this is more likely a "part" holding chapters than a chapter.
const MAX_CHAPTER_PAGES = 60;

/**
 * The chapter a page belongs to, from the table of contents: from its entry's page to the page
 * before the next entry at the same level. `null` when the PDF has no usable table of contents.
 */
export function chapterAt(items: OutlineItem[], pageNumber: number, pageCount: number): Chapter | null {
  let level = items;
  let chapter: Chapter | null = null;
  for (;;) {
    const located = level.filter((item) => item.pageNumber !== null) as (OutlineItem & { pageNumber: number })[];
    let index = -1;
    located.forEach((item, i) => {
      if (item.pageNumber <= pageNumber) index = i;
    });
    if (index === -1) {
      // Before the first entry of this level. Inside a long part that is its opening pages
      // only, not the whole part: its chapters are found on their own pages.
      if (chapter && located.length > 0) return { ...chapter, lastPage: Math.max(chapter.firstPage, located[0].pageNumber - 1) };
      return chapter;
    }
    const item = located[index];
    const next = located[index + 1]?.pageNumber;
    const lastPage: number = next !== undefined ? Math.max(item.pageNumber, next - 1) : (chapter?.lastPage ?? pageCount);
    chapter = { title: item.title, firstPage: item.pageNumber, lastPage };
    // Go one level down only when this level is a long part and its parts have entries.
    if (lastPage - item.pageNumber + 1 <= MAX_CHAPTER_PAGES || item.children.length === 0) return chapter;
    level = item.children;
  }
}

/** Every chapter of the book, in order, by the same rule as `chapterAt`. */
export function listChapters(items: OutlineItem[], pageCount: number): Chapter[] {
  const chapters: Chapter[] = [];
  const seen = new Set<string>();
  for (let page = 1; page <= pageCount; page++) {
    const chapter = chapterAt(items, page, pageCount);
    if (!chapter) continue;
    const key = chapterKey(chapter);
    if (seen.has(key)) continue;
    seen.add(key);
    chapters.push(chapter);
    // Jump to the end of this chapter instead of asking again for each of its pages.
    page = chapter.lastPage;
  }
  return chapters;
}

/** Names a range of pages, to tell chapters (and their saved summaries) apart. */
export function chapterKey(range: { firstPage: number; lastPage: number }): string {
  return `${range.firstPage}-${range.lastPage}`;
}
