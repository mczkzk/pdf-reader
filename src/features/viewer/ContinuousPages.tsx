import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";

import type { PDFDocumentProxy } from "@/lib/pdf/pdfjs";

import { PdfPageCanvas } from "./PdfPageCanvas";
import type { PageSize } from "./usePageSizes";

export type ContinuousPagesHandle = {
  scrollToPage: (pageNumber: number) => void;
};

type Props = {
  pdf: PDFDocumentProxy;
  sizes: PageSize[];
  scale: number;
  /** The page to show first when this view opens. */
  initialPage: number;
  onCurrentPageChange: (pageNumber: number) => void;
  ref?: Ref<ContinuousPagesHandle>;
};

const PAGE_GAP_PX = 16;

/**
 * All pages stacked vertically in one scrolling column.
 * Only pages near the screen are drawn; the rest are empty boxes of the right size, so a long
 * book does not hold hundreds of canvases in memory.
 */
export function ContinuousPages({ pdf, sizes, scale, initialPage, onCurrentPageChange, ref }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const pageRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [nearPages, setNearPages] = useState<Set<number>>(() => new Set());

  const onCurrentPageChangeRef = useRef(onCurrentPageChange);
  onCurrentPageChangeRef.current = onCurrentPageChange;

  useImperativeHandle(ref, () => ({
    scrollToPage(pageNumber) {
      pageRefs.current[pageNumber - 1]?.scrollIntoView({ block: "start" });
    },
  }));

  // Open at the page the reader was on. Runs once: later page changes come from scrolling.
  const initialPageRef = useRef(initialPage);
  useEffect(() => {
    pageRefs.current[initialPageRef.current - 1]?.scrollIntoView({ block: "start" });
  }, []);

  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return;
    const pages = pageRefs.current.filter((el): el is HTMLDivElement => el !== null);

    // Draw pages within one screen height above and below what is visible, so they are ready
    // before they scroll into view.
    const nearObserver = new IntersectionObserver(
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

    // The current page is the one crossing a line 10% down from the top of the screen. A line
    // (rather than "most visible page") also works for pages taller than the screen, and keeping it
    // near the top means jumping to a page, which puts its top edge at the top, makes it current.
    const currentObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            onCurrentPageChangeRef.current(Number((entry.target as HTMLElement).dataset.page));
          }
        }
      },
      { root, rootMargin: "-10% 0px -90% 0px" },
    );

    for (const el of pages) {
      nearObserver.observe(el);
      currentObserver.observe(el);
    }
    return () => {
      nearObserver.disconnect();
      currentObserver.disconnect();
    };
  }, [sizes]);

  return (
    <div ref={scrollRef} className="h-full overflow-auto bg-neutral-200 p-6 dark:bg-neutral-800">
      <div className="flex flex-col items-center" style={{ gap: PAGE_GAP_PX }}>
        {sizes.map((size, i) => {
          const pageNumber = i + 1;
          return (
            <div
              key={pageNumber}
              ref={(el) => {
                pageRefs.current[i] = el;
              }}
              data-page={pageNumber}
              className="bg-white shadow-md"
              style={{ width: Math.floor(size.width * scale), height: Math.floor(size.height * scale) }}
            >
              {nearPages.has(pageNumber) && <PdfPageCanvas pdf={pdf} pageNumber={pageNumber} scale={scale} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}
