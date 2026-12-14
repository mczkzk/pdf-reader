import { useEffect, useRef, useState } from "react";

import type { PageAnnotations } from "@/features/annotations/AnnotationLayer";
import type { PDFDocumentProxy } from "@/lib/pdf/pdfjs";

import type { TranslationLink } from "./PdfPageCanvas";

import { PAGE_GAP_PX, pageBoxSize } from "./layout";
import { PdfPageCanvas } from "./PdfPageCanvas";
import { pageSearch, type ViewerSearch } from "./pageSearch";
import type { PageSize } from "./usePageSizes";

type Props = {
  pdf: PDFDocumentProxy;
  sizes: PageSize[];
  scale: number;
  /** The element that scrolls. Pages near its visible area are drawn. */
  scrollRoot: HTMLElement;
  search: ViewerSearch;
  onGoToPage: (pageNumber: number) => void;
  annotationsFor: (pageNumber: number) => PageAnnotations;
  translationLink?: TranslationLink;
};

/**
 * All pages stacked vertically in one column.
 * Only pages near the screen are drawn; the rest are empty boxes of the right size, so a long
 * book does not hold hundreds of canvases in memory.
 */
export function ContinuousPages({
  pdf,
  sizes,
  scale,
  scrollRoot,
  search,
  onGoToPage,
  annotationsFor,
  translationLink,
}: Props) {
  const pageRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [nearPages, setNearPages] = useState<Set<number>>(() => new Set());

  useEffect(() => {
    // Draw pages within one screen height above and below what is visible, so they are ready
    // before they scroll into view.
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
      { root: scrollRoot, rootMargin: "100% 0px" },
    );
    for (const el of pageRefs.current) {
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [scrollRoot, sizes]);

  return (
    <div className="mx-auto flex w-fit flex-col items-center" style={{ gap: PAGE_GAP_PX }}>
      {sizes.map((size, i) => {
        const pageNumber = i + 1;
        return (
          <div
            key={pageNumber}
            ref={(el) => {
              pageRefs.current[i] = el;
            }}
            data-page={pageNumber}
            className="relative bg-white shadow-md"
            style={pageBoxSize(size, scale)}
          >
            {nearPages.has(pageNumber) && (
              <PdfPageCanvas
                pdf={pdf}
                pageNumber={pageNumber}
                scale={scale}
                search={pageSearch(search, pageNumber)}
                onGoToPage={onGoToPage}
                annotations={annotationsFor(pageNumber)}
                translationLink={translationLink}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
