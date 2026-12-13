import { useCallback, useEffect, useState } from "react";

export type PageSelection = { text: string; pageNumber: number };

/**
 * The last text the reader selected on a page. It survives clicks outside the pages (for example
 * on a button in the AI panel), and goes away when the reader clicks on a page, or with `clear`.
 */
export function useTextSelection(fallbackPage: number) {
  const [selection, setSelection] = useState<PageSelection | null>(null);

  useEffect(() => {
    const onChange = () => {
      const current = window.getSelection();
      if (!current) return;
      const node = current.anchorNode;
      const element = node instanceof Element ? node : node?.parentElement;
      // Only text on the pages counts, not text in the sidebar or the AI panel itself.
      if (!element?.closest(".textLayer")) return;
      if (current.isCollapsed) {
        setSelection(null);
        return;
      }
      const text = current.toString().replace(/\s+/g, " ").trim();
      if (text === "") return;
      const pageNumber = Number(element.closest<HTMLElement>("[data-page]")?.dataset.page) || fallbackPage;
      setSelection({ text, pageNumber });
    };
    document.addEventListener("selectionchange", onChange);
    return () => document.removeEventListener("selectionchange", onChange);
  }, [fallbackPage]);

  const clear = useCallback(() => setSelection(null), []);
  return { selection, clear };
}
