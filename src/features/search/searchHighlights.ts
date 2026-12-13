// Search matches are colored with the CSS Custom Highlight API: the browser paints given text
// ranges, so no elements are added to the text layer. Each drawn page reports its ranges here,
// and the two named highlights are rebuilt from all of them.

const byLayer = new Map<HTMLElement, { all: Range[]; active: Range | null }>();

export function setSearchHighlights(layer: HTMLElement, all: Range[], active: Range | null): void {
  byLayer.set(layer, { all, active });
  sync();
}

export function clearSearchHighlights(layer: HTMLElement): void {
  if (byLayer.delete(layer)) sync();
}

function sync() {
  // Older WebKit versions lack the API. Search still works there, only without colors.
  if (typeof CSS === "undefined" || !("highlights" in CSS)) return;
  const all: Range[] = [];
  const active: Range[] = [];
  for (const entry of byLayer.values()) {
    all.push(...entry.all);
    if (entry.active) active.push(entry.active);
  }
  CSS.highlights.set("search-match", new Highlight(...all));
  CSS.highlights.set("search-active", new Highlight(...active));
}
