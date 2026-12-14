import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from "react";
import { flushSync } from "react-dom";

import { readDocumentFile, updateDocumentMetadata, type DocumentEntry } from "@/lib/api/documents";
import type { PageAnnotations } from "@/features/annotations/AnnotationLayer";
import { AnnotationTools, TOOL_SHORTCUTS } from "@/features/annotations/AnnotationTools";
import { isMarkingTool, TOOL_COLORS, type MarkingTool, type Tool } from "@/features/annotations/tools";
import type { AnnotationsState } from "@/features/annotations/useAnnotations";
import type { Annotation } from "@/lib/api/annotations";
import { getReadingProgress, type ReadingPosition, type ReadingProgress } from "@/lib/api/readingProgress";
import { readerMessage } from "@/lib/errors";
import { loadOutline, type OutlineItem } from "@/lib/pdf/outline";
import { loadPdf, readAuthor, type PDFDocumentProxy } from "@/lib/pdf/pdfjs";
import { clamp } from "@/lib/utils";

import { ContinuousPages } from "./ContinuousPages";
import {
  anchorAt,
  layoutOf,
  PAGE_PADDING_PX,
  pageBoxSize,
  pageIndexAt,
  positionOf,
  READING_LINE,
  readingLineAt,
  scrollTopForPage,
  scrollTopForSpot,
  type PageLayout,
} from "./layout";
import { pageSearch, type ViewerSearch } from "./pageSearch";
import { PdfPageCanvas, type TranslationLink } from "./PdfPageCanvas";
import { useAutoSavePosition } from "./useAutoSavePosition";
import { usePageSizes, type PageSize } from "./usePageSizes";
import { ViewerToolbar, type ViewMode } from "./ViewerToolbar";
import { renderScale, scaleToPercent, stepZoom, zoomFromSaved, zoomToSaved, type Zoom } from "./zoom";

/** A place on a page to bring into view. */
export type RevealSpot = {
  /** Page points below the top of the page. */
  y: number;
  /** Where on the screen to put it, as a fraction of the height (0 top, 0.5 middle). */
  aim: number;
  /** Leave the view alone when the spot is already on screen. */
  onlyIfHidden?: boolean;
  /** Where the spot is on screen sideways now, to scroll sideways if it is out of view. */
  clientX?: number;
};

export type PdfViewerHandle = {
  goToPage: (pageNumber: number) => void;
  /** Opens a page with the spot `y` (page points from its top) a little below the top of the screen. */
  goToPosition: (pageNumber: number, y: number) => void;
};

type Props = {
  document: DocumentEntry;
  onMetadataSaved: (updated: DocumentEntry) => void;
  /** Called with `null` while the PDF is loading, then with its table of contents (empty if none). */
  onOutlineChange: (outline: OutlineItem[] | null) => void;
  onCurrentPageChange: (pageNumber: number) => void;
  /** Called with the parsed PDF once it is open, and with `null` while loading or after closing. */
  onPdfChange: (pdf: PDFDocumentProxy | null) => void;
  search: ViewerSearch;
  annotations: AnnotationsState;
  bookmarkedPages: Set<number>;
  onToggleBookmark: (pageNumber: number) => void;
  /** Called each time the reading position is saved, with the new "last read" time. */
  onProgressSaved: (progress: ReadingProgress) => void;
  leftOpen: boolean;
  onToggleLeft: () => void;
  translationOpen: boolean;
  onToggleTranslation: () => void;
  aiOpen: boolean;
  onToggleAi: () => void;
  translationLink?: TranslationLink;
  ref?: Ref<PdfViewerHandle>;
};

type LoadState =
  | { status: "loading" }
  | { status: "ready"; pdf: PDFDocumentProxy; saved: ReadingPosition | null }
  | { status: "error"; message: string };

const NO_ANNOTATIONS: Annotation[] = [];

export function PdfViewer({
  document,
  onMetadataSaved,
  onOutlineChange,
  onCurrentPageChange,
  onPdfChange,
  search,
  annotations,
  bookmarkedPages,
  onToggleBookmark,
  onProgressSaved,
  leftOpen,
  onToggleLeft,
  translationOpen,
  onToggleTranslation,
  aiOpen,
  onToggleAi,
  translationLink,
  ref,
}: Props) {
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const { id, pageCount } = document;

  useEffect(() => {
    let cancelled = false;
    let destroy: (() => Promise<void>) | null = null;
    setState({ status: "loading" });
    onOutlineChange(null);
    onPdfChange(null);

    (async () => {
      try {
        const [bytes, saved] = await Promise.all([
          readDocumentFile(id),
          // Losing the saved position is better than not opening the book at all.
          getReadingProgress(id).catch(() => null),
        ]);
        const loaded = await loadPdf(bytes);
        destroy = loaded.destroy;
        if (cancelled) {
          await loaded.destroy();
          return;
        }
        setState({ status: "ready", pdf: loaded.pdf, saved });
        onPdfChange(loaded.pdf);

        void loadOutline(loaded.pdf).then(
          (outline) => !cancelled && onOutlineChange(outline),
          // Reading still works without a table of contents, so show it as empty.
          () => !cancelled && onOutlineChange([]),
        );

        // Page count is unknown until the first open; save it so the library can show progress later.
        if (pageCount === 0) {
          const author = await readAuthor(loaded.pdf);
          const updated = await updateDocumentMetadata(id, { author, pageCount: loaded.pdf.numPages });
          if (!cancelled) onMetadataSaved(updated);
        }
      } catch (e) {
        if (!cancelled) setState({ status: "error", message: readerMessage(e) });
      }
    })();

    return () => {
      cancelled = true;
      onPdfChange(null);
      void destroy?.();
    };
    // Reload only when another document is chosen, not when its metadata is refreshed.
  }, [id]);

  if (state.status === "loading") {
    return <CenteredMessage>「{document.title}」を開いています…</CenteredMessage>;
  }
  if (state.status === "error") {
    return <CenteredMessage tone="error">{state.message}</CenteredMessage>;
  }
  return (
    <ReadyViewer
      ref={ref}
      documentId={id}
      pdf={state.pdf}
      saved={state.saved}
      title={document.title}
      search={search}
      annotations={annotations}
      bookmarkedPages={bookmarkedPages}
      onToggleBookmark={onToggleBookmark}
      onProgressSaved={onProgressSaved}
      leftOpen={leftOpen}
      onToggleLeft={onToggleLeft}
      translationOpen={translationOpen}
      onToggleTranslation={onToggleTranslation}
      aiOpen={aiOpen}
      onToggleAi={onToggleAi}
      translationLink={translationLink}
      onCurrentPageChange={onCurrentPageChange}
    />
  );
}

type ReadyViewerProps = {
  documentId: number;
  pdf: PDFDocumentProxy;
  /** Where the reader left off, or `null` the first time the document is opened. */
  saved: ReadingPosition | null;
  title: string;
  search: ViewerSearch;
  annotations: AnnotationsState;
  bookmarkedPages: Set<number>;
  onToggleBookmark: (pageNumber: number) => void;
  onProgressSaved: (progress: ReadingProgress) => void;
  leftOpen: boolean;
  onToggleLeft: () => void;
  translationOpen: boolean;
  onToggleTranslation: () => void;
  aiOpen: boolean;
  onToggleAi: () => void;
  translationLink?: TranslationLink;
  onCurrentPageChange: (pageNumber: number) => void;
  ref?: Ref<PdfViewerHandle>;
};

function ReadyViewer({
  documentId,
  pdf,
  saved,
  title,
  search,
  annotations,
  bookmarkedPages,
  onToggleBookmark,
  onProgressSaved,
  leftOpen,
  onToggleLeft,
  translationOpen,
  onToggleTranslation,
  aiOpen,
  onToggleAi,
  translationLink,
  onCurrentPageChange,
  ref,
}: ReadyViewerProps) {
  const pageCount = pdf.numPages;
  const [currentPage, setCurrentPage] = useState(() => clamp(saved?.currentPage ?? 1, 1, pageCount));
  const [mode, setMode] = useState<ViewMode>(saved?.displayMode ?? "single");
  const [zoom, setZoom] = useState<Zoom>(() => (saved ? zoomFromSaved(saved) : { kind: "fit-width" }));
  // State, not a ref, so the effects below run again once the scroll area exists.
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);
  const visible = useVisibleSize(scrollEl);
  const sizes = usePageSizes(pdf);
  const [tool, setTool] = useState<Tool>("select");
  const [colors, setColors] = useState<Record<MarkingTool, string>>({
    highlight: TOOL_COLORS.highlight[0],
    pen: TOOL_COLORS.pen[0],
    note: TOOL_COLORS.note[0],
  });
  const color = isMarkingTool(tool) ? colors[tool] : "";
  const { create, update, remove, byPage } = annotations;
  const annotationActions = useMemo(() => ({ create, update, remove }), [create, update, remove]);
  const annotationsFor = (pageNumber: number): PageAnnotations => ({
    annotations: byPage.get(pageNumber) ?? NO_ANNOTATIONS,
    tool,
    color,
    actions: annotationActions,
  });

  // The pages currently laid out: every page when scrolling, only the open one in single mode.
  const laidOut = useMemo(
    () => (sizes === null ? null : mode === "continuous" ? sizes : [sizes[currentPage - 1]]),
    [sizes, mode, currentPage],
  );
  // In continuous mode, "fit" uses the largest page so the scale does not change while scrolling
  // through pages of different sizes.
  const scale = useMemo(() => {
    if (laidOut === null || visible === null) return null;
    const fitTo = {
      width: Math.max(...laidOut.map((s) => s.width)),
      height: Math.max(...laidOut.map((s) => s.height)),
    };
    return renderScale(zoom, fitTo, visible);
  }, [laidOut, visible, zoom]);
  const layout = useMemo(() => (laidOut && scale ? layoutOf(laidOut, scale) : null), [laidOut, scale]);
  const tops = layout?.tops ?? null;
  // The layout and state as of the latest render, for code that runs right after forcing one.
  const latest = useRef({ layout, scale, mode, currentPage });
  latest.current = { layout, scale, mode, currentPage };
  const percent = scale === null ? 100 : scaleToPercent(scale);

  // Where the user last scrolled to. Read from here rather than from the element, because the
  // browser may already have cut the scroll position short when the content shrank.
  const lastScrollRef = useRef({ top: 0, left: 0 });
  const scrollTo = useCallback(
    (top: number, left: number) => {
      if (!scrollEl) return;
      scrollEl.scrollTo({ top, left });
      lastScrollRef.current = { top: scrollEl.scrollTop, left: scrollEl.scrollLeft };
    },
    [scrollEl],
  );

  const scheduleSave = useAutoSavePosition(documentId, () => {
    // Nothing is saved until the saved position has been put on screen (the first layout).
    if (previousLayoutRef.current === null || !scrollEl || layout === null) return null;
    const index = mode === "continuous" ? currentPage - 1 : 0;
    const line = readingLineAt(lastScrollRef.current.top, scrollEl.clientHeight);
    return {
      currentPage,
      // Measured on the current page, also when the line is in the gap just outside it.
      scrollPosition: clamp((line - layout.tops[index]) / (layout.heights[index] || 1), 0, 1),
      ...zoomToSaved(zoom, percent),
      displayMode: mode,
      progress: currentPage / pageCount,
    };
  }, onProgressSaved);
  useEffect(() => scheduleSave(), [currentPage, mode, zoom, scheduleSave]);

  useEffect(() => {
    if (!scrollEl) return;
    const el = scrollEl;
    function onScroll() {
      lastScrollRef.current = { top: el.scrollTop, left: el.scrollLeft };
      scheduleSave();
      if (mode !== "continuous" || tops === null) return;
      // The last pages may be too short to ever reach the reading line, so scrolling to the very
      // end counts as being on the last page.
      const atEnd = el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
      const index = atEnd ? tops.length - 1 : pageIndexAt(tops, readingLineAt(el.scrollTop, el.clientHeight));
      setCurrentPage(index + 1);
    }
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [scrollEl, mode, tops, scheduleSave]);

  // When the scale or layout changes, keep the same spot of the same page at the top of the screen.
  const previousLayoutRef = useRef<{ scale: number; layout: PageLayout; mode: ViewMode } | null>(null);
  useLayoutEffect(() => {
    if (!scrollEl || scale === null || layout === null) return;
    const previous = previousLayoutRef.current;
    previousLayoutRef.current = { scale, layout, mode };
    const index = mode === "continuous" ? currentPage - 1 : 0;

    if (previous === null) {
      // Opening the document: put the reading line back where it was on the saved page.
      const top =
        saved === null
          ? scrollTopForPage(layout, index, scrollEl.clientHeight)
          : positionOf(layout, { index, fraction: saved.scrollPosition, outsidePx: 0 }) -
            scrollEl.clientHeight * READING_LINE;
      scrollTo(top, 0);
      // Opening a book counts as reading it, even without scrolling.
      scheduleSave();
      return;
    }
    if (previous.mode !== mode) {
      // Switching layout: start at the top of the current page.
      scrollTo(mode === "continuous" ? scrollTopForPage(layout, index, scrollEl.clientHeight) : 0, 0);
      return;
    }
    if (previous.scale === scale) return;

    const { top, left } = lastScrollRef.current;
    const centerX = left + scrollEl.clientWidth / 2;
    scrollTo(
      positionOf(layout, anchorAt(previous.layout, top)),
      centerX * (scale / previous.scale) - scrollEl.clientWidth / 2,
    );
    // currentPage is read only when the layout switches, which `mode` already covers.
    // `saved` is only read on the first layout.
  }, [scrollEl, scale, layout, mode, scrollTo, scheduleSave]);

  /**
   * Opens a page. With `spot`, brings that place of the page into view instead of its start,
   * without making another page the current one. This is the one way anything jumps in the book
   * (toolbar, contents, links, search, notes, translation), so they all agree on what "current
   * page" means afterward.
   */
  const reveal = useCallback(
    (pageNumber: number, spot?: RevealSpot) => {
      if (!scrollEl) return;
      const target = clamp(pageNumber, 1, pageCount);
      // In single-page mode another page has to be swapped in before its layout is known. (Only
      // then: a forced render is not allowed while React is already rendering, which is when
      // pages ask to show a spot of their own.)
      if (latest.current.mode === "single" && target !== latest.current.currentPage) {
        flushSync(() => setCurrentPage(target));
      } else {
        setCurrentPage(target);
      }
      const now = latest.current;
      if (now.layout === null || now.scale === null) return;
      const index = now.mode === "continuous" ? target - 1 : 0;
      const viewHeight = scrollEl.clientHeight;
      let left = lastScrollRef.current.left;
      if (spot?.clientX !== undefined) {
        const view = scrollEl.getBoundingClientRect();
        // Sideways only when the spot is out of view (a zoomed-in page), then to the middle.
        if (spot.clientX < view.left + 24 || spot.clientX > view.right - 24) {
          left += spot.clientX - (view.left + view.width / 2);
        }
      }
      if (!spot) {
        // A page opened in single mode starts at its top, like turning a page in a book.
        scrollTo(now.mode === "continuous" ? scrollTopForPage(now.layout, index, viewHeight) : 0, left);
        return;
      }
      const yPx = spot.y * now.scale;
      const onScreen = now.layout.tops[index] + yPx - scrollEl.scrollTop;
      if (spot.onlyIfHidden && onScreen >= 24 && onScreen <= viewHeight - 24) return;
      scrollTo(scrollTopForSpot(now.layout, index, yPx, viewHeight, spot.aim), left);
    },
    [scrollEl, pageCount, scrollTo],
  );
  const goToPage = useCallback((pageNumber: number) => reveal(pageNumber), [reveal]);
  // Leaves some room above, so the mark is not stuck to the top edge.
  const goToPosition = useCallback((pageNumber: number, y: number) => reveal(pageNumber, { y, aim: 0.25 }), [reveal]);

  useImperativeHandle(ref, () => ({ goToPage, goToPosition }), [goToPage, goToPosition]);

  const onCurrentPageChangeRef = useRef(onCurrentPageChange);
  onCurrentPageChangeRef.current = onCurrentPageChange;
  useEffect(() => onCurrentPageChangeRef.current(currentPage), [currentPage]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      // Leave keys alone while the user types, for example in the page number box.
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable]")) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "d") {
        e.preventDefault();
        onToggleBookmark(currentPage);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) void annotations.redo();
        else void annotations.undo();
        return;
      }
      if (e.metaKey || e.ctrlKey) {
        // ";" is the plus key on Japanese keyboards.
        if (e.key === "=" || e.key === "+" || e.key === ";") setZoom(stepZoom(percent, "in"));
        else if (e.key === "-") setZoom(stepZoom(percent, "out"));
        else if (e.key === "0") setZoom({ kind: "percent", value: 100 });
        else return;
        e.preventDefault();
        return;
      }
      if (e.altKey) return;
      if (e.key === "Escape") {
        setTool("select");
        return;
      }
      const toolForKey = TOOL_SHORTCUTS[e.key.toLowerCase()];
      if (toolForKey && !e.shiftKey) {
        setTool(toolForKey);
        return;
      }

      const keyToPage: Record<string, number> = {
        ArrowLeft: currentPage - 1,
        ArrowRight: currentPage + 1,
      };
      // In continuous mode these keys keep their normal job of scrolling.
      if (mode === "single") {
        Object.assign(keyToPage, { PageUp: currentPage - 1, PageDown: currentPage + 1, Home: 1, End: pageCount });
      }
      const target = keyToPage[e.key];
      if (target === undefined) return;
      e.preventDefault();
      goToPage(target);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [currentPage, mode, pageCount, percent, goToPage, annotations, onToggleBookmark]);

  if (sizes === null) return <CenteredMessage>ページを並べています…</CenteredMessage>;

  return (
    <div className="flex h-full flex-col">
      <ViewerToolbar
        title={title}
        currentPage={currentPage}
        pageCount={pageCount}
        mode={mode}
        zoom={zoom}
        percent={percent}
        onGoToPage={goToPage}
        onModeChange={setMode}
        onZoomChange={setZoom}
        bookmarked={bookmarkedPages.has(currentPage)}
        onToggleBookmark={() => onToggleBookmark(currentPage)}
        leftOpen={leftOpen}
        onToggleLeft={onToggleLeft}
        translationOpen={translationOpen}
        onToggleTranslation={onToggleTranslation}
        aiOpen={aiOpen}
        onToggleAi={onToggleAi}
        tools={
          <AnnotationTools
            tool={tool}
            color={color}
            canUndo={annotations.canUndo}
            canRedo={annotations.canRedo}
            onToolChange={setTool}
            onColorChange={(c) => isMarkingTool(tool) && setColors((prev) => ({ ...prev, [tool]: c }))}
            onUndo={() => void annotations.undo()}
            onRedo={() => void annotations.redo()}
          />
        }
      />
      {annotations.error && (
        <div role="alert" className="text-destructive flex items-center gap-2 border-b px-4 py-1.5 text-xs">
          <span className="flex-1">{annotations.error}</span>
          <button type="button" className="underline" onClick={annotations.dismissError}>
            閉じる
          </button>
        </div>
      )}
      <div
        ref={setScrollEl}
        className="min-h-0 flex-1 overflow-auto bg-neutral-200 [scrollbar-gutter:stable] dark:bg-neutral-800"
        style={{ padding: PAGE_PADDING_PX }}
      >
        {scale !== null &&
          laidOut !== null &&
          scrollEl !== null &&
          (mode === "single" ? (
            <div
              data-page={currentPage}
              className="relative mx-auto w-fit bg-white shadow-md"
              style={pageBoxSize(laidOut[0], scale)}
            >
              <PdfPageCanvas
                pdf={pdf}
                pageNumber={currentPage}
                scale={scale}
                search={pageSearch(search, currentPage)}
                onGoToPage={goToPage}
                onReveal={reveal}
                annotations={annotationsFor(currentPage)}
                translationLink={translationLink}
              />
            </div>
          ) : (
            <ContinuousPages
              pdf={pdf}
              sizes={sizes}
              scale={scale}
              scrollRoot={scrollEl}
              search={search}
              onGoToPage={goToPage}
              onReveal={reveal}
              annotationsFor={annotationsFor}
              translationLink={translationLink}
            />
          ))}
      </div>
    </div>
  );
}

/** The size of the element's visible area, excluding scroll bars, kept up to date as it resizes. */
function useVisibleSize(el: HTMLElement | null): PageSize | null {
  const [size, setSize] = useState<PageSize | null>(null);
  useEffect(() => {
    if (!el) return;
    const observer = new ResizeObserver(() => setSize({ width: el.clientWidth, height: el.clientHeight }));
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);
  return size;
}

function CenteredMessage({ children, tone }: { children: React.ReactNode; tone?: "error" }) {
  return (
    <div className="flex h-full items-center justify-center p-6">
      <p className={tone === "error" ? "text-destructive text-sm" : "text-muted-foreground text-sm"}>{children}</p>
    </div>
  );
}
