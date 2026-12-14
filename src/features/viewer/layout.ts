import type { PageSize } from "./usePageSizes";

// Page positions are computed from these numbers instead of measured from the screen, so the
// viewer can find "which page is at this scroll position" for pages that are not drawn yet.
// They must match the padding and gap the page column is drawn with.
export const PAGE_PADDING_PX = 24;
export const PAGE_GAP_PX = 16;

export function pageBoxSize(size: PageSize, scale: number): PageSize {
  return { width: Math.floor(size.width * scale), height: Math.floor(size.height * scale) };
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
