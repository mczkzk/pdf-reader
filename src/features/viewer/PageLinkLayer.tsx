import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";

import { loadPageLinks, type PageLink } from "@/lib/pdf/links";
import type { PDFDocumentProxy } from "@/lib/pdf/pdfjs";

type Props = {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  onGoToPage: (pageNumber: number) => void;
};

type PlacedLink = { link: PageLink; left: number; top: number; width: number; height: number };

/** Clickable areas over the page's links: jumps inside the book, or web links in the browser. */
export function PageLinkLayer({ pdf, pageNumber, scale, onGoToPage }: Props) {
  const [placed, setPlaced] = useState<PlacedLink[]>([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const page = await pdf.getPage(pageNumber);
        const links = await loadPageLinks(pdf, page);
        if (cancelled) return;
        const viewport = page.getViewport({ scale });
        setPlaced(
          links.map((link) => {
            // PDF areas are measured from the bottom left; the screen's from the top left.
            const [ax, ay, bx, by] = link.rect;
            const [x1, y1] = viewport.convertToViewportPoint(ax, ay) as [number, number];
            const [x2, y2] = viewport.convertToViewportPoint(bx, by) as [number, number];
            return {
              link,
              left: Math.min(x1, x2),
              top: Math.min(y1, y2),
              width: Math.abs(x2 - x1),
              height: Math.abs(y2 - y1),
            };
          }),
        );
      } catch {
        // Without its links the page can still be read.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pdf, pageNumber, scale]);

  return (
    <div className="pointer-events-none absolute inset-0 z-10">
      {placed.map(({ link, left, top, width, height }, i) => {
        const { target } = link;
        const label = target.kind === "page" ? `Go to page ${target.pageNumber}` : target.url;
        return (
          <button
            key={i}
            type="button"
            title={label}
            aria-label={label}
            className="pointer-events-auto absolute cursor-pointer rounded-sm hover:bg-blue-500/10"
            style={{ left, top, width, height }}
            onClick={() => {
              if (target.kind === "page") onGoToPage(target.pageNumber);
              else void openUrl(target.url);
            }}
          />
        );
      })}
    </div>
  );
}
