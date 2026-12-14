import { memo } from "react";

import type { PageAnnotations } from "@/features/annotations/AnnotationLayer";
import type { ViewerSearch } from "@/features/search/useSearch";
import type { HoveredSentence } from "@/features/translation/hover";
import type { PDFDocumentProxy } from "@/lib/pdf/pdfjs";

import { PAGE_PADDING_PX, pageBoxSize, type PageLayout } from "./layout";
import { PdfPageCanvas } from "./PdfPageCanvas";
import type { RevealSpot } from "./PdfViewer";
import type { PageSize } from "./usePageSizes";

/** The first and last page to draw, as positions in the list of pages. */
export type PageWindow = { first: number; last: number };

type Props = {
  pdf: PDFDocumentProxy;
  sizes: PageSize[];
  scale: number;
  layout: PageLayout;
  /** The pages near the visible part of the scroll area. Only these exist on screen. */
  window: PageWindow;
  search: ViewerSearch;
  onGoToPage: (pageNumber: number) => void;
  onReveal: (pageNumber: number, spot: RevealSpot) => void;
  annotationsFor: (pageNumber: number) => PageAnnotations;
  hovered: HoveredSentence | null;
  onTextHover?: (pageNumber: number, offset: number | null) => void;
};

/**
 * All pages stacked vertically in one column, as tall as the whole book.
 * Only the pages near the screen are created, each placed where the layout says it goes, so a
 * thousand-page book costs the same to show as a short one.
 */
export const ContinuousPages = memo(function ContinuousPages({
  pdf,
  sizes,
  scale,
  layout,
  window,
  search,
  onGoToPage,
  onReveal,
  annotationsFor,
  hovered,
  onTextHover,
}: Props) {
  const last = sizes.length - 1;
  const width = Math.max(...sizes.map((size) => pageBoxSize(size, scale).width));
  // The scroll area adds the margin around the column, so positions here leave it out.
  const height = layout.tops[last] + layout.heights[last] - PAGE_PADDING_PX;

  const pages = [];
  for (let i = window.first; i <= Math.min(window.last, last); i++) {
    const pageNumber = i + 1;
    const box = pageBoxSize(sizes[i], scale);
    pages.push(
      <div
        key={pageNumber}
        data-page={pageNumber}
        className="absolute bg-white shadow-md"
        style={{ ...box, top: layout.tops[i] - PAGE_PADDING_PX, left: (width - box.width) / 2 }}
      >
        <PdfPageCanvas
          pdf={pdf}
          pageNumber={pageNumber}
          scale={scale}
          search={search}
          onGoToPage={onGoToPage}
          onReveal={onReveal}
          annotations={annotationsFor(pageNumber)}
          hovered={hovered?.pageNumber === pageNumber ? hovered : null}
          onTextHover={onTextHover}
        />
      </div>,
    );
  }

  return (
    <div className="relative mx-auto" style={{ width, height }}>
      {pages}
    </div>
  );
});

/** The pages within one screen height above and below what is visible, so they are ready early. */
export function pageWindowAt(layout: PageLayout, scrollTop: number, viewHeight: number): PageWindow {
  const { tops, heights } = layout;
  let first = 0;
  while (first < tops.length - 1 && tops[first] + heights[first] < scrollTop - viewHeight) first++;
  let last = first;
  while (last < tops.length - 1 && tops[last + 1] < scrollTop + viewHeight * 2) last++;
  return { first, last };
}
