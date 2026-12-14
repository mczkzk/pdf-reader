import { useEffect, useRef, useState } from "react";

import { clearSearchHighlights, setSearchHighlights } from "@/features/search/searchHighlights";
import { TextLayer, type PDFDocumentProxy } from "@/lib/pdf/pdfjs";
import { setSourceHighlight, type HoveredSentence } from "@/features/translation/hover";
import { caretAt, mapTextLayer, offsetOf, rangeBetween } from "@/lib/pdf/textLayerMap";
import { findRangesInTextLayer } from "@/lib/pdf/textSearch";

import { AnnotationControls, AnnotationShapes, type PageAnnotations } from "@/features/annotations/AnnotationLayer";

import { READING_LINE } from "./layout";
import { PageLinkLayer } from "./PageLinkLayer";
import "@/lib/pdf/textLayer.css";
import { readerMessage } from "@/lib/errors";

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
  /** Links this page's text with the translation pane while it is open. */
  translationLink?: TranslationLink;
};

export type TranslationLink = {
  hovered: HoveredSentence | null;
  /** Called with the position in the page text under the pointer, or `null` when it leaves. */
  onTextHover: (pageNumber: number, offset: number | null) => void;
};

/**
 * Draws one PDF page, with its text as an invisible layer on top so it can be selected, and the
 * links and annotations in layers of their own, never in the canvas.
 * The parent must be positioned (for example `relative`) and the size of the page.
 */
export function PdfPageCanvas({ pdf, pageNumber, scale, search, onGoToPage, annotations, translationLink }: Props) {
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

  // The sentence pointed at in the translation pane, marked on the page.
  const hovered = translationLink?.hovered?.pageNumber === pageNumber ? translationLink.hovered : null;
  const jumpedForKeyRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    const container = textLayerRef.current;
    if (!container || textVersion === 0 || !hovered) return;
    const range = rangeBetween(mapTextLayer(container), hovered.start, hovered.end);
    setSourceHighlight(range);
    if (range && hovered.jumpKey !== undefined && jumpedForKeyRef.current !== hovered.jumpKey) {
      jumpedForKeyRef.current = hovered.jumpKey;
      bringIntoView(range, container);
    }
    return () => setSourceHighlight(null);
  }, [hovered, textVersion]);

  // Pointing at text on the page finds its sentence in the translation.
  const onTextHover = translationLink?.onTextHover;
  useEffect(() => {
    const container = textLayerRef.current;
    if (!container || !onTextHover || textVersion === 0) return;
    const map = mapTextLayer(container);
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
  }, [onTextHover, pageNumber, textVersion]);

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
    return <p className="text-destructive text-sm">{pageNumber} ページを表示できませんでした。{error}</p>;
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

/**
 * Scrolls a marked spot into view only if it is not on screen already, and never so far that its
 * page stops being the current page: the current page is the one crossing a line near the top of
 * the screen, so centering a spot near the top of a page would hand "current" to the page before,
 * and the translation would switch pages under the reader.
 */
function bringIntoView(range: Range, layer: HTMLElement) {
  const scroller = layer.closest<HTMLElement>(".overflow-auto");
  const page = layer.closest<HTMLElement>("[data-page]");
  if (!scroller || !page) return;
  const view = scroller.getBoundingClientRect();
  const spot = range.getBoundingClientRect();
  const margin = 24;
  if (spot.top >= view.top + margin && spot.bottom <= view.bottom - margin) return;

  // Aim for the spot a third of the way down the screen...
  let move = spot.top - (view.top + view.height / 3);
  // ...but keep the top of its page above the line that decides the current page.
  const pageTopAfter = page.getBoundingClientRect().top - move;
  const line = view.top + view.height * READING_LINE;
  if (pageTopAfter > line) move += pageTopAfter - (line - margin);
  scroller.scrollTo({ top: scroller.scrollTop + move, left: scroller.scrollLeft });
}
