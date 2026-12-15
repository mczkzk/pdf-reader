import { useCallback, useEffect, useState } from "react";

import { mapTextLayer, offsetOf } from "@/lib/pdf/textLayerMap";

export type PageSelection = {
  text: string;
  pageNumber: number;
  /**
   * The text around the selection with the selected part between 【 and 】, so a question like
   * "what does this refer to?" can be answered, and the right one of several equal words is
   * meant. `null` when the place of the selection in the page text could not be found.
   */
  around: string | null;
};

// Enough for a few sentences on each side.
const AROUND_CHARS = 400;

/**
 * The last text the reader selected on a page. It survives clicks outside the pages (for example
 * on a button in the AI panel), and goes away when the reader clicks on a page, or with `clear`.
 */
export function useTextSelection() {
  const [selection, setSelection] = useState<PageSelection | null>(null);

  useEffect(() => {
    const onChange = () => {
      const current = window.getSelection();
      if (!current) return;
      const node = current.anchorNode;
      const element = node instanceof Element ? node : node?.parentElement;
      // Only text on the pages counts, not text in the left pane or the AI column itself.
      if (!element?.closest(".textLayer")) return;
      if (current.isCollapsed) {
        setSelection(null);
        return;
      }
      const text = current.toString().replace(/\s+/g, " ").trim();
      if (text === "") return;
      // Every page, in either layout, is inside an element that carries its number.
      const pageNumber = Number(element.closest<HTMLElement>("[data-page]")?.dataset.page);
      if (!pageNumber) return;
      const layer = element.closest<HTMLElement>(".textLayer");
      const range = current.getRangeAt(0);
      // This runs on almost every pointer move of a drag. The same words on the same page
      // (the usual case between two moves) keep the old object, so nothing is drawn again and
      // the page text is not walked through again.
      setSelection((previous) =>
        previous && previous.text === text && previous.pageNumber === pageNumber
          ? previous
          : { text, pageNumber, around: layer ? textAround(layer, range) : null },
      );
    };
    document.addEventListener("selectionchange", onChange);
    return () => document.removeEventListener("selectionchange", onChange);
  }, []);

  const clear = useCallback(() => setSelection(null), []);
  return { selection, clear };
}

function textAround(layer: HTMLElement, range: Range): string | null {
  const map = mapTextLayer(layer);
  const start = offsetOf(map, range.startContainer, range.startOffset);
  const end = offsetOf(map, range.endContainer, range.endOffset);
  if (start === null || end === null || end <= start) return null;
  const before = map.text.slice(Math.max(0, start - AROUND_CHARS), start);
  const after = map.text.slice(end, end + AROUND_CHARS);
  return `${before}【${map.text.slice(start, end)}】${after}`;
}
