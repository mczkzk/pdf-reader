import type { PageSize } from "./usePageSizes";

// Page positions are computed from these numbers instead of measured from the screen, so the
// viewer can find "which page is at this scroll position" for pages that are not drawn yet.
// They must match the padding and gap the page column is drawn with.
export const PAGE_PADDING_PX = 24;
export const PAGE_GAP_PX = 16;

export function pageBoxSize(size: PageSize, scale: number): PageSize {
  return { width: Math.floor(size.width * scale), height: Math.floor(size.height * scale) };
}

/**
 * The pages shown together as an open book: the cover alone, then 2 and 3, 4 and 5, and so on
 * (a last page without a partner alone again).
 */
export function spreadOf(pageNumber: number, pageCount: number): number[] {
  if (pageNumber <= 1) return [1];
  const left = pageNumber % 2 === 0 ? pageNumber : pageNumber - 1;
  return left < pageCount ? [left, left + 1] : [left];
}

/**
 * The room an open book takes at scale 1. Two pages wide also when one page is shown alone, so
 * that fitting to the window gives the cover the same size as the pages after it.
 */
export function spreadSize(sizes: PageSize[], pages: number[]): PageSize {
  const shown = pages.map((n) => sizes[n - 1]);
  return {
    width: shown.length === 2 ? shown[0].width + shown[1].width : shown[0].width * 2,
    height: Math.max(...shown.map((size) => size.height)),
  };
}

/** The distance from the top of the scroll area to the top of each page. */
export function pageTops(sizes: PageSize[], scale: number): number[] {
  const tops: number[] = [];
  let y = PAGE_PADDING_PX;
  for (const size of sizes) {
    tops.push(y);
    y += pageBoxSize(size, scale).height + PAGE_GAP_PX;
  }
  return tops;
}

/** The index of the last page that starts at or above `y`, or 0 when `y` is above the first page. */
export function pageIndexAt(tops: number[], y: number): number {
  let low = 0;
  let high = tops.length - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (tops[mid] <= y) low = mid;
    else high = mid - 1;
  }
  return low;
}

// How far down the screen (as a fraction of its height) a page must reach to count as the current
// page while scrolling. Near the top, so jumping to a page, which puts its top there, makes it current.
export const READING_LINE = 0.1;

/** The pages as laid out in the scroll area: where each starts and how tall it is, in pixels. */
export type PageLayout = { tops: number[]; heights: number[] };

export function layoutOf(sizes: PageSize[], scale: number): PageLayout {
  return { tops: pageTops(sizes, scale), heights: sizes.map((size) => pageBoxSize(size, scale).height) };
}

/**
 * A scroll position described by the page it is on, so it can be found again after the layout
 * changes (zoom, window size, another session). `fraction` is how far down that page, 0 to 1;
 * `outsidePx` is how far above the page (negative) or below its end (positive) the position is,
 * for positions in the margins and gaps between pages.
 */
export type Anchor = { index: number; fraction: number; outsidePx: number };

export function anchorAt({ tops, heights }: PageLayout, y: number): Anchor {
  const index = pageIndexAt(tops, y);
  const offset = y - tops[index];
  if (offset < 0) return { index, fraction: 0, outsidePx: offset };
  if (offset > heights[index]) return { index, fraction: 1, outsidePx: offset - heights[index] };
  return { index, fraction: heights[index] === 0 ? 0 : offset / heights[index], outsidePx: 0 };
}

export function positionOf({ tops, heights }: PageLayout, anchor: Anchor): number {
  return tops[anchor.index] + anchor.fraction * heights[anchor.index] + anchor.outsidePx;
}

/** Where the line that decides the current page is, for a scroll position. */
export function readingLineAt(scrollTop: number, viewHeight: number): number {
  return scrollTop + viewHeight * READING_LINE;
}

/**
 * The scroll position that shows a page from its start: a little margin above it, but never so
 * much that the page before would still be the current one (in a very short window).
 */
export function scrollTopForPage({ tops }: PageLayout, index: number, viewHeight: number): number {
  return tops[index] - Math.min(PAGE_PADDING_PX, Math.max(viewHeight * READING_LINE - 1, 0));
}

/**
 * The scroll position that puts a spot of a page (`yPx` below the page's top) at `aim` of the
 * screen height (0 top, 0.5 middle), without making another page the current one: a spot near
 * the top of its page is shown from the start of the page instead.
 */
export function scrollTopForSpot(layout: PageLayout, index: number, yPx: number, viewHeight: number, aim: number): number {
  const wanted = layout.tops[index] + yPx - viewHeight * aim;
  return Math.max(wanted, scrollTopForPage(layout, index, viewHeight));
}
