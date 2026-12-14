import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from "react";

import { readDocumentFile, updateDocumentMetadata, type DocumentEntry } from "@/lib/api/documents";
import type { PageAnnotations } from "@/features/annotations/AnnotationLayer";
import { AnnotationTools, TOOL_SHORTCUTS } from "@/features/annotations/AnnotationTools";
import { isMarkingTool, TOOL_COLORS, type MarkingTool, type Tool } from "@/features/annotations/tools";
import type { AnnotationsState } from "@/features/annotations/useAnnotations";
import type { Annotation } from "@/lib/api/annotations";
import { getReadingProgress, type ReadingPosition, type ReadingProgress } from "@/lib/api/readingProgress";
import { loadOutline, type OutlineItem } from "@/lib/pdf/outline";
import { loadPdf, readAuthor, type PDFDocumentProxy } from "@/lib/pdf/pdfjs";

import { ContinuousPages } from "./ContinuousPages";
import { PAGE_PADDING_PX, pageBoxSize, pageIndexAt, pageTops } from "./layout";
import { pageSearch, type ViewerSearch } from "./pageSearch";
import { PdfPageCanvas, type TranslationLink } from "./PdfPageCanvas";
import { useAutoSavePosition } from "./useAutoSavePosition";
import { usePageSizes, type PageSize } from "./usePageSizes";
import { ViewerToolbar, type ViewMode } from "./ViewerToolbar";
import { renderScale, scaleToPercent, stepZoom, zoomFromSaved, zoomToSaved, type Zoom } from "./zoom";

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
  aiOpen: boolean;
  onToggleAi: () => void;
  translationOpen: boolean;
  onToggleTranslation: () => void;
  translationLink?: TranslationLink;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  status?: React.ReactNode;
  ref?: Ref<PdfViewerHandle>;
};

type LoadState =
  | { status: "loading" }
  | { status: "ready"; pdf: PDFDocumentProxy; saved: ReadingPosition | null }
  | { status: "error"; message: string };

// How far down the screen (as a fraction of its height) a page must reach to count as the current
// page while scrolling. Near the top, so jumping to a page, which puts its top there, makes it current.
const READING_LINE = 0.1;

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
  aiOpen,
  onToggleAi,
  translationOpen,
  onToggleTranslation,
  translationLink,
  sidebarOpen,
  onToggleSidebar,
  status,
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
        if (!cancelled) setState({ status: "error", message: String(e) });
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
    return <CenteredMessage>Opening {document.title}…</CenteredMessage>;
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
      aiOpen={aiOpen}
      onToggleAi={onToggleAi}
      translationOpen={translationOpen}
      onToggleTranslation={onToggleTranslation}
      translationLink={translationLink}
      sidebarOpen={sidebarOpen}
      onToggleSidebar={onToggleSidebar}
      status={status}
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
  aiOpen: boolean;
  onToggleAi: () => void;
  translationOpen: boolean;
  onToggleTranslation: () => void;
  translationLink?: TranslationLink;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  status?: React.ReactNode;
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
  aiOpen,
  onToggleAi,
  translationOpen,
  onToggleTranslation,
  translationLink,
  sidebarOpen,
  onToggleSidebar,
  status,
  onCurrentPageChange,
  ref,
}: ReadyViewerProps) {
  const pageCount = pdf.numPages;
  const [currentPage, setCurrentPage] = useState(() => Math.min(Math.max(saved?.currentPage ?? 1, 1), pageCount));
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
  const tops = useMemo(() => (laidOut && scale ? pageTops(laidOut, scale) : null), [laidOut, scale]);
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

  // Set once the saved position is on screen. Until then nothing is saved.
  const restoredRef = useRef(false);
  const scheduleSave = useAutoSavePosition(documentId, () => {
    if (!restoredRef.current || !scrollEl || tops === null || laidOut === null || scale === null) return null;
    const index = mode === "continuous" ? currentPage - 1 : 0;
    const height = pageBoxSize(laidOut[index], scale).height;
    const readingLine = lastScrollRef.current.top + scrollEl.clientHeight * READING_LINE;
    return {
      currentPage,
      scrollPosition: Math.min(Math.max((readingLine - tops[index]) / height, 0), 1),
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
      const index = atEnd ? tops.length - 1 : pageIndexAt(tops, el.scrollTop + el.clientHeight * READING_LINE);
      setCurrentPage(index + 1);
    }
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [scrollEl, mode, tops, scheduleSave]);

  // When the scale or layout changes, keep the same spot of the same page at the top of the screen.
  const previousLayoutRef = useRef<{ scale: number; tops: number[]; laidOut: PageSize[]; mode: ViewMode } | null>(
    null,
  );
  useLayoutEffect(() => {
    if (!scrollEl || scale === null || tops === null || laidOut === null) return;
    const previous = previousLayoutRef.current;
    previousLayoutRef.current = { scale, tops, laidOut, mode };

    if (previous === null) {
      // Opening the document: put the reading line back where it was on the saved page.
      const index = mode === "continuous" ? currentPage - 1 : 0;
      const height = pageBoxSize(laidOut[index], scale).height;
      const top =
        saved === null
          ? tops[index] - PAGE_PADDING_PX
          : tops[index] + saved.scrollPosition * height - scrollEl.clientHeight * READING_LINE;
      scrollTo(top, 0);
      restoredRef.current = true;
      // Opening a book counts as reading it, even without scrolling.
      scheduleSave();
      return;
    }
    if (previous.mode !== mode) {
      // Switching layout: start at the top of the current page.
      scrollTo(mode === "continuous" ? tops[currentPage - 1] - PAGE_PADDING_PX : 0, 0);
      return;
    }
    if (previous.scale === scale) return;

    const { top, left } = lastScrollRef.current;
    const index = pageIndexAt(previous.tops, top);
    const oldHeight = pageBoxSize(previous.laidOut[index], previous.scale).height;
    const newHeight = pageBoxSize(laidOut[index], scale).height;
    const fraction = Math.min(Math.max((top - previous.tops[index]) / oldHeight, 0), 1);
    const centerX = left + scrollEl.clientWidth / 2;
    scrollTo(
      tops[index] + fraction * newHeight,
      centerX * (scale / previous.scale) - scrollEl.clientWidth / 2,
    );
    // currentPage is read only when the layout switches, which `mode` already covers.
    // `saved` is only read on the first layout.
  }, [scrollEl, scale, tops, laidOut, mode, scrollTo, scheduleSave]);

  const goToPage = useCallback(
    (pageNumber: number) => {
      const target = Math.min(Math.max(pageNumber, 1), pageCount);
      setCurrentPage(target);
      if (mode === "continuous" && tops) scrollTo(tops[target - 1] - PAGE_PADDING_PX, lastScrollRef.current.left);
      // A new page in single mode starts at its top, like turning a page in a book.
      else scrollTo(0, lastScrollRef.current.left);
    },
    [mode, pageCount, tops, scrollTo],
  );

  // A spot to scroll to once its page is laid out: in single mode the page (and maybe the scale)
  // changes first, so the position is only known after that render.
  const pendingSpotRef = useRef<{ pageNumber: number; y: number } | null>(null);
  const goToPosition = useCallback(
    (pageNumber: number, y: number) => {
      pendingSpotRef.current = { pageNumber, y };
      goToPage(pageNumber);
    },
    [goToPage],
  );
  useLayoutEffect(() => {
    const spot = pendingSpotRef.current;
    if (!spot || !scrollEl || tops === null || scale === null) return;
    const index = mode === "continuous" ? spot.pageNumber - 1 : 0;
    if (mode === "single" && spot.pageNumber !== currentPage) return;
    pendingSpotRef.current = null;
    // Leave some room above, so the mark is not stuck to the top edge.
    scrollTo(tops[index] + spot.y * scale - scrollEl.clientHeight * 0.25, lastScrollRef.current.left);
  });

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

  if (sizes === null) return <CenteredMessage>Laying out pages…</CenteredMessage>;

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
        aiOpen={aiOpen}
        onToggleAi={onToggleAi}
        translationOpen={translationOpen}
        onToggleTranslation={onToggleTranslation}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={onToggleSidebar}
        status={status}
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
            Dismiss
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
