import { memo, useEffect, useRef, useState } from "react";
import { Bookmark } from "lucide-react";

import { useNearPages } from "@/features/viewer/useNearPages";
import { usePageSizes } from "@/features/viewer/usePageSizes";
import type { PDFDocumentProxy } from "@/lib/pdf/pdfjs";
import { cn } from "@/lib/utils";

type Props = {
  pdf: PDFDocumentProxy;
  currentPage: number;
  bookmarkedPages: Set<number>;
  onSelectPage: (pageNumber: number) => void;
};

// Two fit side by side in the left pane at its usual width.
const THUMBNAIL_WIDTH = 120;

/** Small pictures of every page. Only those near the visible part of the list are drawn. */
export const ThumbnailPanel = memo(function ThumbnailPanel({ pdf, currentPage, bookmarkedPages, onSelectPage }: Props) {
  const sizes = usePageSizes(pdf);
  // State, not a ref, so the list is watched once it exists (it is not drawn while sizes load).
  const [list, setList] = useState<HTMLUListElement | null>(null);
  const itemRefs = useRef<(HTMLLIElement | null)[]>([]);
  const nearPages = useNearPages(list, itemRefs, sizes);

  // Keep the page being read in view in the list, also when the list first opens.
  useEffect(() => {
    itemRefs.current[currentPage - 1]?.scrollIntoView({ block: "nearest" });
  }, [currentPage, sizes]);

  if (sizes === null) {
    return <p className="text-muted-foreground px-3 pt-2 text-sm">ページを並べています…</p>;
  }

  return (
    // As many side by side as the pane's width takes, so a wider pane shows more pages at once.
    <ul
      ref={setList}
      aria-label="ページ一覧"
      className="grid min-h-0 flex-1 content-start gap-3 overflow-y-auto px-2 py-3"
      style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${THUMBNAIL_WIDTH + 8}px, 1fr))` }}
    >
      {sizes.map((size, i) => {
        const pageNumber = i + 1;
        const height = Math.round((size.height / size.width) * THUMBNAIL_WIDTH);
        const isCurrent = pageNumber === currentPage;
        return (
          <li
            key={pageNumber}
            ref={(el) => {
              itemRefs.current[i] = el;
            }}
            data-page={pageNumber}
            className="scroll-my-3"
          >
            <button
              type="button"
              aria-label={`${pageNumber} ページ`}
              aria-current={isCurrent ? "page" : undefined}
              onClick={() => onSelectPage(pageNumber)}
              className="group mx-auto flex flex-col items-center gap-1"
            >
              <span
                className={cn(
                  "relative block overflow-hidden rounded-sm bg-white shadow-sm ring-offset-2 transition-shadow",
                  isCurrent ? "ring-primary ring-2" : "group-hover:ring-border group-hover:ring-2",
                )}
                style={{ width: THUMBNAIL_WIDTH, height }}
              >
                {nearPages.has(pageNumber) && <ThumbnailCanvas pdf={pdf} pageNumber={pageNumber} width={THUMBNAIL_WIDTH} />}
                {bookmarkedPages.has(pageNumber) && (
                  <Bookmark
                    aria-label="ブックマーク済み"
                    className="absolute top-0 right-1.5 size-4 fill-red-500 text-red-500"
                  />
                )}
              </span>
              <span className={cn("text-xs tabular-nums", isCurrent ? "font-medium" : "text-muted-foreground")}>
                {pageNumber}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
});

/** A page drawn small, `width` CSS pixels wide. */
export function ThumbnailCanvas({ pdf, pageNumber, width }: { pdf: PDFDocumentProxy; pageNumber: number; width: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    let renderTask: ReturnType<Awaited<ReturnType<PDFDocumentProxy["getPage"]>>["render"]> | null = null;

    (async () => {
      try {
        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;
        const pixelRatio = window.devicePixelRatio || 1;
        const scale = (width / page.getViewport({ scale: 1 }).width) * pixelRatio;
        const viewport = page.getViewport({ scale });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        renderTask = page.render({ canvas, viewport });
        await renderTask.promise;
      } catch {
        // A thumbnail that cannot be drawn stays blank; the page itself shows the error.
      }
    })();

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pdf, pageNumber, width]);

  return <canvas ref={canvasRef} className="block h-full w-full" />;
}
