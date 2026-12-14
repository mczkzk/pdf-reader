import { useEffect, useState, type RefObject } from "react";

/**
 * The page numbers of the elements near what is visible in `root`: within one screen height
 * above and below, so they can be drawn before they scroll into view, and only they.
 * Each element in `items` carries its page number as `data-page`. `layout` is whatever decides
 * which elements exist, so they are watched again when it changes.
 */
export function useNearPages(
  root: HTMLElement | null,
  items: RefObject<(HTMLElement | null)[]>,
  layout: unknown,
): Set<number> {
  const [nearPages, setNearPages] = useState<Set<number>>(() => new Set());

  useEffect(() => {
    if (!root) return;
    const observer = new IntersectionObserver(
      (entries) => {
        setNearPages((prev) => {
          const next = new Set(prev);
          for (const entry of entries) {
            const n = Number((entry.target as HTMLElement).dataset.page);
            if (entry.isIntersecting) next.add(n);
            else next.delete(n);
          }
          return next;
        });
      },
      { root, rootMargin: "100% 0px" },
    );
    for (const el of items.current) {
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [root, items, layout]);

  return nearPages;
}
