import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";

import { resolvePageNumber } from "./outline";
import { getPageContent, type PageContent } from "./textSearch";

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
  const made = (await Promise.all(annotations.map((annotation) => toLink(pdf, annotation)))).filter(
    (link): link is PageLink => link !== null,
  );
  // Many PDFs only print a web address, without making it a link. Other readers make those
  // clickable too, so a reader expects it. Where the PDF has its own link, that one is kept.
  const written = linksInText(await getPageContent(pdf, page.pageNumber)).filter(
    (link) => !made.some((other) => contains(other.rect, link.rect)),
  );
  return [...made, ...written];
}

/** Web addresses written out in the page's text, with the area each line of them covers. */
export function linksInText({ text, pieces }: PageContent): PageLink[] {
  const lineEnds = new Set(pieces.filter((piece) => piece.endsLine).map((piece) => piece.end));
  const links: PageLink[] = [];
  for (const match of text.matchAll(/https?:\/\/[^\s<>"]+/g)) {
    let url = match[0];
    let end = match.index + url.length;
    // A long address is broken over lines at a hyphen: it goes on with the next line's first word.
    while (url.endsWith("-") && lineEnds.has(end)) {
      const more = /^[^\s<>"]+/.exec(text.slice(end + 1))?.[0];
      if (!more) break;
      url += more;
      end += 1 + more.length;
    }
    // A full stop or bracket after an address belongs to the sentence, not to the address.
    const trimmed = url.replace(/[.,;:!?)\]}'"]+$/, "");
    end -= url.length - trimmed.length;
    if (!isSafeUrl(trimmed)) continue;
    for (const rect of areasOf(pieces, match.index, end)) links.push({ rect, target: { kind: "url", url: trimmed } });
  }
  return links;
}

/** One area per line for the characters from `start` to `end` of the page text. */
function areasOf(pieces: PageContent["pieces"], start: number, end: number): PageLink["rect"][] {
  const areas: PageLink["rect"][] = [];
  for (const piece of pieces) {
    const from = Math.max(start, piece.start);
    const to = Math.min(end, piece.end);
    if (from >= to) continue;
    // Where a character sits inside a piece is not known, so it is taken as evenly spaced:
    // close enough for an area to click.
    const perChar = piece.width / (piece.end - piece.start);
    const [x, y] = [piece.transform[4], piece.transform[5]];
    const rect: PageLink["rect"] = [
      x + (from - piece.start) * perChar,
      y - piece.height * 0.25,
      x + (to - piece.start) * perChar,
      y + piece.height,
    ];
    const last = areas[areas.length - 1];
    // Pieces on the same line make one area.
    if (last && Math.abs(last[1] - rect[1]) < 1) last[2] = Math.max(last[2], rect[2]);
    else areas.push(rect);
  }
  return areas;
}

/** Whether the middle of `inner` is inside `outer`. */
function contains(outer: PageLink["rect"], inner: PageLink["rect"]): boolean {
  const [x, y] = [(inner[0] + inner[2]) / 2, (inner[1] + inner[3]) / 2];
  return x >= Math.min(outer[0], outer[2]) && x <= Math.max(outer[0], outer[2]) && y >= Math.min(outer[1], outer[3]) && y <= Math.max(outer[1], outer[3]);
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
