import type { ReadingPosition } from "@/lib/api/readingProgress";
import { clamp } from "@/lib/utils";

import { PAGE_PADDING_PX } from "./layout";
import type { PageSize } from "./usePageSizes";

export type Zoom = { kind: "fit-width" } | { kind: "fit-page" } | { kind: "percent"; value: number };

// PDF sizes are in points (1/72 inch) and CSS pixels are 1/96 inch, so at 100% a page shows at
// its printed size.
const CSS_PX_PER_POINT = 96 / 72;

export const MIN_PERCENT = 25;
export const MAX_PERCENT = 400;
export const PRESET_PERCENTS = [50, 75, 100, 125, 150, 200, 300, 400];
const STEP_PERCENTS = [25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400];

/**
 * The scale to draw pages at, where 1 means one PDF point per CSS pixel.
 * `fitTo` is the page size the "fit" choices should fit into the visible area.
 */
export function renderScale(zoom: Zoom, fitTo: PageSize, visible: PageSize): number {
  let scale: number;
  if (zoom.kind === "percent") {
    scale = (zoom.value / 100) * CSS_PX_PER_POINT;
  } else {
    const widthScale = (visible.width - 2 * PAGE_PADDING_PX) / fitTo.width;
    const heightScale = (visible.height - 2 * PAGE_PADDING_PX) / fitTo.height;
    scale = zoom.kind === "fit-width" ? widthScale : Math.min(widthScale, heightScale);
  }
  // Keep pages readable in a tiny window, and avoid canvases too large to draw. A scale near 0
  // would also give every page zero height, so all of them would count as on screen and be drawn.
  const min = (MIN_PERCENT / 100) * CSS_PX_PER_POINT;
  const max = (MAX_PERCENT / 100) * CSS_PX_PER_POINT;
  return Number.isFinite(scale) ? clamp(scale, min, max) : min;
}

export function scaleToPercent(scale: number): number {
  return Math.round((scale / CSS_PX_PER_POINT) * 100);
}

/** The next step up or down from what is on screen now, so zooming from "fit width" feels natural. */
export function stepZoom(currentPercent: number, direction: "in" | "out"): Zoom {
  const next =
    direction === "in"
      ? STEP_PERCENTS.find((p) => p > currentPercent)
      : [...STEP_PERCENTS].reverse().find((p) => p < currentPercent);
  const fallback = direction === "in" ? MAX_PERCENT : MIN_PERCENT;
  return { kind: "percent", value: next ?? fallback };
}

export function zoomFromSaved({ zoomFit, zoomLevel }: Pick<ReadingPosition, "zoomFit" | "zoomLevel">): Zoom {
  if (zoomFit === "width") return { kind: "fit-width" };
  if (zoomFit === "page") return { kind: "fit-page" };
  const value = Math.round(zoomLevel * 100);
  return { kind: "percent", value: clamp(value, MIN_PERCENT, MAX_PERCENT) };
}

/** `percent` is what is on screen, saved too for "fit" choices as a record of what they gave. */
export function zoomToSaved(zoom: Zoom, percent: number): Pick<ReadingPosition, "zoomFit" | "zoomLevel"> {
  const zoomFit = zoom.kind === "fit-width" ? "width" : zoom.kind === "fit-page" ? "page" : null;
  return { zoomFit, zoomLevel: percent / 100 };
}
