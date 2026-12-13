import { useEffect, useRef, useState } from "react";

import { clearSearchHighlights, setSearchHighlights } from "@/features/search/searchHighlights";
import { TextLayer, type PDFDocumentProxy } from "@/lib/pdf/pdfjs";
import { findRangesInTextLayer } from "@/lib/pdf/textSearch";

import { AnnotationControls, AnnotationShapes, type PageAnnotations } from "@/features/annotations/AnnotationLayer";

import { PageLinkLayer } from "./PageLinkLayer";
import "@/lib/pdf/textLayer.css";

/** What to highlight on this page. */
export type PageSearch = {
  query: string;
  /** Which match on this page is selected, or `null` when the selected one is elsewhere. */
  activeIndex: number | null;
  /** Changes on every selection, so the page scrolls to the match once per selection. */
  activeKey: number;
};

type Props = {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  /** 1 means the page's own size in CSS pixels. */
  scale: number;
  search?: PageSearch;
  /** For links inside the PDF that lead to another page. */
  onGoToPage: (pageNumber: number) => void;
  annotations: PageAnnotations;
};

/**
 * Draws one PDF page, with its text as an invisible layer on top so it can be selected.
 * The parent must be positioned (for example `relative`) and the size of the page.
 * Annotations will go in a separate layer on top, never into this canvas.
 */
export function PdfPageCanvas({ pdf, pageNumber, scale, search, onGoToPage, annotations }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  // Counts finished text layer renders, so highlights are placed again on the new text.
  const [textVersion, setTextVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let cancelled = false;
    let renderTask: ReturnType<Awaited<ReturnType<PDFDocumentProxy["getPage"]>>["render"]> | null = null;

    (async () => {
      try {
        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;

        // Render at the screen's real pixel density so text stays sharp on Retina displays.
        const pixelRatio = window.devicePixelRatio || 1;
        const viewport = page.getViewport({ scale: scale * pixelRatio });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${Math.floor(viewport.width / pixelRatio)}px`;
        canvas.style.height = `${Math.floor(viewport.height / pixelRatio)}px`;

        renderTask = page.render({ canvas, viewport });
        await renderTask.promise;
        setError(null);
      } catch (e) {
        // A newer render replaced this one: not an error the user needs to see.
        if (cancelled || (e instanceof Error && e.name === "RenderingCancelledException")) return;
        setError(String(e));
      }
    })();

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pdf, pageNumber, scale]);

  useEffect(() => {
    const container = textLayerRef.current;
    if (!container) return;

    let cancelled = false;
    let textLayer: TextLayer | null = null;

    (async () => {
      try {
        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;
        container.replaceChildren();
        textLayer = new TextLayer({
          textContentSource: page.streamTextContent(),
          container,
          viewport: page.getViewport({ scale }),
        });
        await textLayer.render();
        // Text PDF.js leaves at the end; dragging over it keeps a selection that runs past the
        // last line from jumping to the start of the page.
        const end = document.createElement("div");
        end.className = "endOfContent";
        container.append(end);
        if (!cancelled) setTextVersion((v) => v + 1);
      } catch {
        // Without text the page can still be read, only not selected.
      }
    })();

    return () => {
      cancelled = true;
      textLayer?.cancel();
    };
  }, [pdf, pageNumber, scale]);

  const query = search?.query.trim() ?? "";
  const activeIndex = search?.activeIndex ?? null;
  const activeKey = search?.activeKey ?? 0;
  const scrolledForKeyRef = useRef<number | null>(null);
  useEffect(() => {
    const container = textLayerRef.current;
    if (!container || textVersion === 0) return;
    if (query === "") {
      clearSearchHighlights(container);
      return;
    }
    const ranges = findRangesInTextLayer(container, query);
    const active = activeIndex === null ? null : (ranges[activeIndex] ?? null);
    setSearchHighlights(
      container,
      ranges.filter((r): r is Range => r !== null),
      active,
    );
    // Bring the selected match to the middle of the screen, once per selection, so zooming or
    // redrawing later does not pull the view back to it.
    if (active && scrolledForKeyRef.current !== activeKey) {
      scrolledForKeyRef.current = activeKey;
      active.startContainer.parentElement?.scrollIntoView({ block: "center", inline: "nearest" });
    }
  }, [query, activeIndex, activeKey, textVersion]);

  useEffect(() => {
    const container = textLayerRef.current;
    return () => {
      if (container) clearSearchHighlights(container);
    };
  }, []);

  // While dragging a selection, the empty part of the page joins in, as in the PDF.js viewer.
  useEffect(() => {
    const container = textLayerRef.current;
    if (!container) return;
    const stop = () => container.classList.remove("selecting");
    const start = () => {
      container.classList.add("selecting");
      window.addEventListener("pointerup", stop, { once: true });
    };
    container.addEventListener("pointerdown", start);
    return () => {
      container.removeEventListener("pointerdown", start);
      window.removeEventListener("pointerup", stop);
    };
  }, []);

  if (error) {
    return <p className="text-destructive text-sm">Could not draw page {pageNumber}: {error}</p>;
  }
  return (
    <>
      <canvas ref={canvasRef} className="block bg-white" />
      <AnnotationShapes annotations={annotations.annotations} scale={scale} />
      <div
        ref={textLayerRef}
        className="textLayer"
        style={{ "--total-scale-factor": scale } as React.CSSProperties}
      />
      <PageLinkLayer pdf={pdf} pageNumber={pageNumber} scale={scale} onGoToPage={onGoToPage} />
      <AnnotationControls {...annotations} pageNumber={pageNumber} scale={scale} textLayerRef={textLayerRef} />
    </>
  );
}
