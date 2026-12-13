import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";

import { resolvePageNumber } from "./outline";

export type PageLink = {
  /** The clickable area in PDF units: [x1, y1, x2, y2], measured from the bottom left. */
  rect: [number, number, number, number];
  target: { kind: "page"; pageNumber: number } | { kind: "url"; url: string };
};

// Only kinds of links that open in a normal app. A PDF could also point at local files or
// scripts, which should never run from a click in a book.
const SAFE_PROTOCOLS = new Set(["http:", "https:", "mailto:", "tel:"]);

/** The links on a page that lead somewhere this app can go. */
export async function loadPageLinks(pdf: PDFDocumentProxy, page: PDFPageProxy): Promise<PageLink[]> {
  const annotations: unknown[] = await page.getAnnotations({ intent: "display" });
  const links = await Promise.all(annotations.map((annotation) => toLink(pdf, annotation)));
  return links.filter((link): link is PageLink => link !== null);
}

async function toLink(pdf: PDFDocumentProxy, annotation: unknown): Promise<PageLink | null> {
  if (typeof annotation !== "object" || annotation === null) return null;
  const { subtype, rect, url, dest } = annotation as { subtype?: unknown; rect?: unknown; url?: unknown; dest?: unknown };
  if (subtype !== "Link" || !isRect(rect)) return null;

  if (typeof url === "string" && isSafeUrl(url)) return { rect, target: { kind: "url", url } };
  if (dest !== undefined && dest !== null) {
    const pageNumber = await resolvePageNumber(pdf, dest);
    if (pageNumber !== null) return { rect, target: { kind: "page", pageNumber } };
  }
  return null;
}

function isRect(value: unknown): value is [number, number, number, number] {
  return Array.isArray(value) && value.length === 4 && value.every((n) => typeof n === "number");
}

function isSafeUrl(url: string): boolean {
  try {
    return SAFE_PROTOCOLS.has(new URL(url).protocol);
  } catch {
    return false;
  }
}
