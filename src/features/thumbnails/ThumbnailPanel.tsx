import { useEffect, useRef, useState } from "react";
import { Bookmark } from "lucide-react";

import { usePageSizes } from "@/features/viewer/usePageSizes";
import type { PDFDocumentProxy } from "@/lib/pdf/pdfjs";
import { cn } from "@/lib/utils";

type Props = {
  pdf: PDFDocumentProxy;
  currentPage: number;
  bookmarkedPages: Set<number>;
  onSelectPage: (pageNumber: number) => void;
};

const THUMBNAIL_WIDTH = 140;

/** Small pictures of every page. Only those near the visible part of the list are drawn. */
export function ThumbnailPanel({ pdf, currentPage, bookmarkedPages, onSelectPage }: Props) {
  const sizes = usePageSizes(pdf);
  const listRef = useRef<HTMLUListElement>(null);
  const itemRefs = useRef<(HTMLLIElement | null)[]>([]);
  const [nearPages, setNearPages] = useState<Set<number>>(() => new Set());

  useEffect(() => {
    const root = listRef.current;
    if (!root || sizes === null) return;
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
    for (const el of itemRefs.current) {
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [sizes]);

  // Keep the page being read in view in the list, also when the list first opens.
  useEffect(() => {
    itemRefs.current[currentPage - 1]?.scrollIntoView({ block: "nearest" });
  }, [currentPage, sizes]);

  if (sizes === null) {
    return <p className="text-muted-foreground px-3 pt-2 text-sm">Laying out pages…</p>;
  }

  return (
    <ul ref={listRef} aria-label="Pages" className="min-h-0 flex-1 overflow-y-auto px-2 py-3">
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
            className="mb-3 scroll-my-3"
          >
            <button
              type="button"
              aria-label={`Page ${pageNumber}`}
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
                {nearPages.has(pageNumber) && <ThumbnailCanvas pdf={pdf} pageNumber={pageNumber} />}
                {bookmarkedPages.has(pageNumber) && (
                  <Bookmark
                    aria-label="Bookmarked"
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
}

function ThumbnailCanvas({ pdf, pageNumber }: { pdf: PDFDocumentProxy; pageNumber: number }) {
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
        const scale = (THUMBNAIL_WIDTH / page.getViewport({ scale: 1 }).width) * pixelRatio;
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
  }, [pdf, pageNumber]);

  return <canvas ref={canvasRef} className="block h-full w-full" />;
}
