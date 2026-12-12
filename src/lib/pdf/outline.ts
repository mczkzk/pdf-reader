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

async function resolvePageNumber(pdf: PDFDocumentProxy, dest: RawOutlineItem["dest"]): Promise<number | null> {
  try {
    // A destination is either a name to look up, or a list whose first value says which page.
    const explicit = typeof dest === "string" ? await pdf.getDestination(dest) : dest;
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
