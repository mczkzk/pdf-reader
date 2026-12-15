import { memo, useEffect, useMemo, useRef, useState } from "react";

import { clearSearchHighlights, setSearchHighlights } from "@/features/search/searchHighlights";
import { TextLayer, type PDFDocumentProxy } from "@/lib/pdf/pdfjs";
import type { ViewerSearch } from "@/features/search/useSearch";
import { setSourceHighlight, type HoveredSentence } from "@/features/translation/hover";
import { caretAt, mapTextLayer, offsetOf, rangeBetween } from "@/lib/pdf/textLayerMap";
import { findRangesInTextLayer } from "@/lib/pdf/textSearch";

import { AnnotationControls, AnnotationShapes, type PageAnnotations } from "@/features/annotations/AnnotationLayer";

import { PageLinkLayer } from "./PageLinkLayer";
import type { RevealSpot } from "./PdfViewer";
import "@/lib/pdf/textLayer.css";
import { readerMessage } from "@/lib/errors";

type Props = {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  /** 1 means the page's own size in CSS pixels. */
  scale: number;
  search: ViewerSearch;
  /** For links inside the PDF that lead to another page. */
  onGoToPage: (pageNumber: number) => void;
  /** Asks the viewer to bring a spot of a page into view. Pages never scroll by themselves. */
  onReveal: (pageNumber: number, spot: RevealSpot) => void;
  annotations: PageAnnotations;
  /** The sentence of this page pointed at in the translation, to mark here. */
  hovered: HoveredSentence | null;
  /**
   * Called with the position in the page text under the pointer, or `null` when it leaves.
   * Only given while the translation is open.
   */
  onTextHover?: (pageNumber: number, offset: number | null) => void;
};

/**
 * Draws one PDF page, with its text as an invisible layer on top so it can be selected, and the
 * links and annotations in layers of their own, never in the canvas.
 * The parent must be positioned (for example `relative`) and the size of the page.
 */
export const PdfPageCanvas = memo(function PdfPageCanvas({
  pdf,
  pageNumber,
  scale,
  search,
  onGoToPage,
  onReveal,
  annotations,
  hovered,
  onTextHover,
}: Props) {
  // Where a marked piece of text is on this page, in the terms the viewer scrolls by.
  const spotOf = (range: Range, layer: HTMLElement) => {
    const mark = range.getBoundingClientRect();
    return { y: (mark.top - layer.getBoundingClientRect().top) / scale, clientX: mark.left + mark.width / 2 };
  };
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  // Counts finished text layer renders, so highlights are placed again on the new text.
  const [textVersion, setTextVersion] = useState(0);
  const scaleRef = useRef(scale);
  scaleRef.current = scale;
  const [error, setError] = useState<string | null>(null);
  // Some PDFs give their sizes in a unit larger than a point; the text has to grow with it.
  const [userUnit, setUserUnit] = useState(1);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let cancelled = false;
    // What the canvas holds is not this page until the drawing below has finished. Whoever
    // takes a picture of the page (the ask section) waits for the mark set at the end.
    delete canvas.dataset.drawn;
    setError(null);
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

        setUserUnit(page.userUnit || 1);
        renderTask = page.render({ canvas, viewport });
        await renderTask.promise;
        if (!cancelled) canvas.dataset.drawn = String(pageNumber);
      } catch (e) {
        // A newer render replaced this one: not an error the user needs to see.
        if (cancelled || (e instanceof Error && e.name === "RenderingCancelledException")) return;
        setError(readerMessage(e));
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
          viewport: page.getViewport({ scale: scaleRef.current }),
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
    // Not rebuilt when the scale changes: the layer sizes itself from --total-scale-factor (set
    // where it is drawn), so zooming keeps the same text, and with it the reader's selection.
  }, [pdf, pageNumber]);

  const query = search.query.trim();
  const activeIndex = search.active?.pageNumber === pageNumber ? search.active.indexOnPage : null;
  const activeKey = search.active?.key ?? 0;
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
      onReveal(pageNumber, { ...spotOf(active, container), aim: 0.5 });
    }
  }, [query, activeIndex, activeKey, textVersion]);

  useEffect(() => {
    const container = textLayerRef.current;
    return () => {
      if (container) clearSearchHighlights(container);
    };
  }, []);

  // The sentence pointed at in the translation pane, marked on the page.
  // Where each character of the page text is in the layer, worked out once per drawn text.
  const textMap = useMemo(
    () => (textVersion > 0 && textLayerRef.current ? mapTextLayer(textLayerRef.current) : null),
    [textVersion],
  );
  const jumpedForKeyRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    const container = textLayerRef.current;
    if (!container || !textMap || !hovered) return;
    const range = rangeBetween(textMap, hovered.start, hovered.end);
    setSourceHighlight(range);
    if (range && hovered.jumpKey !== undefined && jumpedForKeyRef.current !== hovered.jumpKey) {
      jumpedForKeyRef.current = hovered.jumpKey;
      onReveal(pageNumber, { ...spotOf(range, container), aim: 1 / 3, onlyIfHidden: true });
    }
    return () => setSourceHighlight(null);
  }, [hovered, textMap]);

  // Pointing at text on the page finds its sentence in the translation.
  useEffect(() => {
    const container = textLayerRef.current;
    if (!container || !onTextHover || !textMap) return;
    const map = textMap;
    let frame = 0;
    const onMove = (e: MouseEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const caret = caretAt(e.clientX, e.clientY);
        const element = caret?.node.parentElement;
        // The browser finds the nearest text even over empty space; only count text actually
        // under the pointer.
        const box = element?.getBoundingClientRect();
        const over = box && e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom;
        const offset = caret && over ? offsetOf(map, caret.node, caret.offset) : null;
        onTextHover(pageNumber, offset);
      });
    };
    const onLeave = () => {
      cancelAnimationFrame(frame);
      onTextHover(pageNumber, null);
    };
    container.addEventListener("mousemove", onMove);
    container.addEventListener("mouseleave", onLeave);
    return () => {
      cancelAnimationFrame(frame);
      container.removeEventListener("mousemove", onMove);
      container.removeEventListener("mouseleave", onLeave);
    };
  }, [onTextHover, pageNumber, textMap]);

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

  return (
    <>
      {/* Shown over the canvas, which stays: this component draws the next page too (one page
          at a time), and with its canvas gone no later page could be drawn. */}
      {error && (
        <p className="text-destructive bg-background absolute inset-0 z-40 p-4 text-sm">
          {pageNumber} ページを表示できませんでした。{error}
        </p>
      )}
      <canvas ref={canvasRef} className="block bg-white" />
      <AnnotationShapes annotations={annotations.annotations} scale={scale} />
      <div
        ref={textLayerRef}
        className="textLayer"
        style={{ "--total-scale-factor": scale * userUnit } as React.CSSProperties}
      />
      <PageLinkLayer pdf={pdf} pageNumber={pageNumber} scale={scale} onGoToPage={onGoToPage} />
      <AnnotationControls {...annotations} pageNumber={pageNumber} scale={scale} textLayerRef={textLayerRef} />
    </>
  );
});
