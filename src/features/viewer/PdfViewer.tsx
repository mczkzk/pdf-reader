import {
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Ref,
} from "react";
import { flushSync } from "react-dom";
import { ArrowLeft, ArrowRight } from "lucide-react";

import { Button } from "@/components/ui/button";

import { readDocumentFile, setDocumentLanguage, updateDocumentMetadata, type DocumentEntry } from "@/lib/api/documents";
import { isJapaneseBook, pagesToSample } from "@/lib/pdf/language";
import { getPageText } from "@/lib/pdf/textSearch";
import type { PageAnnotations } from "@/features/annotations/AnnotationLayer";
import { AnnotationTools, TOOL_SHORTCUTS } from "@/features/annotations/AnnotationTools";
import { isMarkingTool, TOOL_COLORS, type MarkingTool, type Tool } from "@/features/annotations/tools";
import type { AnnotationsState } from "@/features/annotations/useAnnotations";
import type { Capture } from "@/features/ask/services";
import type { ViewerSearch } from "@/features/search/useSearch";
import type { HoveredSentence } from "@/features/translation/hover";
import type { Annotation } from "@/lib/api/annotations";
import { getReadingProgress, type ReadingPosition, type ReadingProgress } from "@/lib/api/readingProgress";
import { readerMessage } from "@/lib/errors";
import { loadOutline, type OutlineItem } from "@/lib/pdf/outline";
import { usePageLabels } from "@/lib/pdf/pageLabels";
import { loadPdf, readBookInfo, type PDFDocumentProxy } from "@/lib/pdf/pdfjs";
import { clamp, cn } from "@/lib/utils";

import { ContinuousPages, pageWindowAt, type PageWindow } from "./ContinuousPages";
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
  spreadOf,
  spreadSize,
  type PageLayout,
} from "./layout";
import { PdfPageCanvas } from "./PdfPageCanvas";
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
  /** Moves on to a page as reading does, leaving no place to come back to. */
  turnToPage: (pageNumber: number) => void;
  /** Switches to the tool that frames part of a page to ask an AI about. */
  startCapture: () => void;
  stopCapture: () => void;
};

type Props = {
  document: DocumentEntry;
  onMetadataSaved: (updated: DocumentEntry) => void;
  /** Called with `null` while the PDF is loading, then with its table of contents (empty if none). */
  onOutlineChange: (outline: OutlineItem[] | null) => void;
  onCurrentPageChange: (pageNumber: number) => void;
  /** Called with the pages on screen together: one, or the two of an open book. */
  onShownPagesChange: (pageNumbers: number[]) => void;
  /** Called with the parsed PDF once it is open, and with `null` while loading or after closing. */
  onPdfChange: (pdf: PDFDocumentProxy | null) => void;
  /** Called once with the book and its parsed PDF together, when it has been opened. */
  onOpened: (documentId: number, pdf: PDFDocumentProxy) => void;
  search: ViewerSearch;
  annotations: AnnotationsState;
  bookmarkedPages: Set<number>;
  onToggleBookmark: (pageNumber: number) => void;
  /** Called each time the reading position is saved, with the new "last read" time. */
  onProgressSaved: (progress: ReadingProgress) => void;
  /** Called with the part of a page framed with the capture tool. */
  onCapture: (capture: Capture) => void;
  /** Called when the capture tool is taken up or put down, however that happened. */
  onCapturingChange: (capturing: boolean) => void;
  /** The sentence pointed at in the translation, or being read aloud, to mark on its page. */
  hovered: HoveredSentence | null;
  /** The button for reading aloud, shown in the toolbar. */
  readAloud: React.ReactNode;
  /** What is needed while something is read aloud: floats at the top of the pages. */
  readAloudPlayer: React.ReactNode;
  /** Given while the translation is open: reports the text position under the pointer. */
  onTextHover?: (pageNumber: number, offset: number | null) => void;
  ref?: Ref<PdfViewerHandle>;
};

type LoadState =
  | { status: "loading" }
  | { status: "ready"; pdf: PDFDocumentProxy; saved: ReadingPosition | null }
  | { status: "error"; message: string };

const NO_ANNOTATIONS: Annotation[] = [];

/** Loads a document, then shows it. Everything else is passed on to the viewer itself. */
export const PdfViewer = memo(function PdfViewer({
  document,
  onMetadataSaved,
  onOutlineChange,
  onPdfChange,
  onOpened,
  ...viewer
}: Props) {
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const { id, pageCount, title, filePath, language } = document;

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
        onOpened(id, loaded.pdf);

        void loadOutline(loaded.pdf).then(
          (outline) => !cancelled && onOutlineChange(outline),
          // Reading still works without a table of contents, so show it as empty.
          () => !cancelled && onOutlineChange([]),
        );

        // Which language the book is in is not known until its pages have been read once.
        // Books not looked at yet are not translated, so this comes first.
        if (language === null) {
          const japanese = await Promise.all(pagesToSample(loaded.pdf.numPages).map((n) => getPageText(loaded.pdf, n))).then(
            isJapaneseBook,
            // Pages that cannot be read cannot be translated either; "english" lets the rest go on.
            () => false,
          );
          try {
            const updated = await setDocumentLanguage(id, japanese ? "japanese" : "english", false);
            if (!cancelled) onMetadataSaved(updated);
          } catch (e) {
            // Tried again the next time the book is opened.
            console.error("Could not save the book's language", e);
          }
        }

        // Page count is unknown until the first open; save it so the library can show progress later.
        // The book is also still named after its file then (or since before the app read titles),
        // which for a downloaded book is often an order number: the PDF's own title is better.
        const fileName = filePath.split("/").pop()?.replace(/\.pdf$/i, "");
        if (pageCount === 0 || title === fileName) {
          try {
            const info = await readBookInfo(loaded.pdf);
            // Nothing new to save: a book whose PDF has no title keeps its file name for good.
            if (pageCount !== 0 && info.title === null) return;
            const updated = await updateDocumentMetadata(id, { ...info, pageCount: loaded.pdf.numPages });
            if (!cancelled) onMetadataSaved(updated);
          } catch (e) {
            // The book is open and readable; only its page count in the library is missing, and
            // it is tried again the next time the book is opened.
            console.error("Could not save the page count", e);
          }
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
  return <ReadyViewer {...viewer} documentId={id} pdf={state.pdf} saved={state.saved} title={document.title} />;
});

type ReadyViewerProps = Omit<Props, "document" | "onMetadataSaved" | "onOutlineChange" | "onPdfChange" | "onOpened"> & {
  documentId: number;
  pdf: PDFDocumentProxy;
  /** Where the reader left off, or `null` the first time the document is opened. */
  saved: ReadingPosition | null;
  title: string;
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
  onCapture,
  onCapturingChange,
  hovered,
  readAloud,
  readAloudPlayer,
  onTextHover,
  onCurrentPageChange,
  onShownPagesChange,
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
  const pageLabels = usePageLabels(pdf);
  const [tool, setTool] = useState<Tool>("select");
  // The AI column shows whether a part is being framed. It learns that from here, the one place
  // that knows: the tool is also taken up by its key and put down by Esc or any other tool.
  const capturing = tool === "capture";
  useEffect(() => onCapturingChange(capturing), [capturing, onCapturingChange]);
  const [colors, setColors] = useState<Record<MarkingTool, string>>({
    highlight: TOOL_COLORS.highlight[0],
    pen: TOOL_COLORS.pen[0],
    note: TOOL_COLORS.note[0],
  });
  const color = isMarkingTool(tool) ? colors[tool] : "";
  const { create, update, remove, byPage } = annotations;
  const annotationActions = useMemo(() => ({ create, update, remove }), [create, update, remove]);
  // After framing a part of the page, the reader goes back to reading.
  const capture = useCallback(
    (captured: Capture) => {
      setTool("select");
      onCapture(captured);
    },
    [onCapture],
  );
  // The same object for a page until something in it changes, so pages are not drawn again for
  // nothing.
  const annotationsFor = useMemo(() => {
    const made = new Map<number, PageAnnotations>();
    return (pageNumber: number): PageAnnotations => {
      let page = made.get(pageNumber);
      if (!page) {
        page = {
          annotations: byPage.get(pageNumber) ?? NO_ANNOTATIONS,
          tool,
          color,
          actions: annotationActions,
          onCapture: capture,
        };
        made.set(pageNumber, page);
      }
      return page;
    };
  }, [byPage, tool, color, annotationActions, capture]);

  // The pages on screen together when pages are turned rather than scrolled: the open one, or
  // the two of an open book.
  const shownPages = useMemo(
    () => (mode === "spread" ? spreadOf(currentPage, pageCount) : [currentPage]),
    [mode, currentPage, pageCount],
  );
  const firstShown = shownPages[0];
  const lastShown = shownPages[shownPages.length - 1];
  const turnsTo = useMemo(
    () => ({ previous: firstShown > 1 ? firstShown - 1 : null, next: lastShown < pageCount ? lastShown + 1 : null }),
    [firstShown, lastShown, pageCount],
  );
  // What is laid out: every page when scrolling, otherwise one box (a page, or an open book).
  const laidOut = useMemo(
    () =>
      sizes === null
        ? null
        : mode === "continuous"
          ? sizes
          : [mode === "spread" ? spreadSize(sizes, spreadOf(firstShown, pageCount)) : sizes[firstShown - 1]],
    [sizes, mode, firstShown, pageCount],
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
  // Which pages exist on screen in continuous mode: those near the visible part.
  const [pageWindow, setPageWindow] = useState<PageWindow>({ first: 0, last: 0 });
  // Where the last jump (`reveal`) left the screen, until the reader scrolls away from it.
  const jumpedToRef = useRef<{ top: number } | null>(null);
  const syncPageWindow = useCallback(() => {
    const { layout, mode } = latest.current;
    if (!scrollEl || layout === null || mode !== "continuous") return;
    const next = pageWindowAt(layout, scrollEl.scrollTop, scrollEl.clientHeight);
    setPageWindow((current) => (current.first === next.first && current.last === next.last ? current : next));
  }, [scrollEl]);
  const scrollTo = useCallback(
    (top: number, left: number) => {
      if (!scrollEl) return;
      scrollEl.scrollTo({ top, left });
      lastScrollRef.current = { top: scrollEl.scrollTop, left: scrollEl.scrollLeft };
      // Right away rather than on the scroll event, so the pages jumped to are there at once.
      syncPageWindow();
    },
    [scrollEl, syncPageWindow],
  );
  // Zooming or resizing changes which pages are near, without any scrolling.
  useLayoutEffect(() => syncPageWindow(), [layout, visible, syncPageWindow]);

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
      syncPageWindow();
      if (mode !== "continuous" || tops === null) return;
      // Still where a jump put the reader: the page jumped to stays the current one. Near the
      // end of the book the screen cannot scroll far enough to bring it to the reading line,
      // and the rules below would name the last page instead.
      const jumped = jumpedToRef.current;
      if (jumped && Math.abs(el.scrollTop - jumped.top) < 1) return;
      jumpedToRef.current = null;
      // The last pages may be too short to ever reach the reading line, so scrolling to the very
      // end counts as being on the last page.
      const atEnd = el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
      const index = atEnd ? tops.length - 1 : pageIndexAt(tops, readingLineAt(el.scrollTop, el.clientHeight));
      setCurrentPage(index + 1);
    }
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [scrollEl, mode, tops, scheduleSave, syncPageWindow]);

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
      // When turning pages, another page has to be swapped in before its layout is known. (Only
      // then: a forced render is not allowed while React is already rendering, which is when
      // pages ask to show a spot of their own.)
      const before = latest.current;
      const onScreenNow = before.mode === "spread" ? spreadOf(before.currentPage, pageCount) : [before.currentPage];
      if (before.mode !== "continuous" && !onScreenNow.includes(target)) {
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
      } else {
        const yPx = spot.y * now.scale;
        const onScreen = now.layout.tops[index] + yPx - scrollEl.scrollTop;
        const heightInView = spot.onlyIfHidden && onScreen >= 24 && onScreen <= viewHeight - 24;
        // In view up and down, it can still be off to the side of a zoomed-in page.
        if (heightInView && left === lastScrollRef.current.left) return;
        scrollTo(heightInView ? scrollEl.scrollTop : scrollTopForSpot(now.layout, index, yPx, viewHeight, spot.aim), left);
      }
      jumpedToRef.current = { top: scrollEl.scrollTop };
    },
    [scrollEl, pageCount, scrollTo],
  );
  const turnToPage = useCallback((pageNumber: number) => reveal(pageNumber), [reveal]);

  // The places the reader jumped away from (a link, the contents, a search result, a page
  // number), so that looking something up does not cost them their place. Turning pages and
  // scrolling leave nothing here. `landed` is the page the last jump or return ended on: the
  // way back is offered on screen only around it, and by its keys for as long as the book is open.
  const [trail, setTrail] = useState<{ back: Place[]; forward: Place[]; landed: number | null }>(NO_TRAIL);
  const placeNow = useCallback((): Place | null => {
    const now = latest.current;
    if (now.layout === null || now.scale === null) return null;
    const index = now.mode === "continuous" ? now.currentPage - 1 : 0;
    // How far down the current page the top of the screen is, in page points.
    return { page: now.currentPage, y: Math.max(0, (lastScrollRef.current.top - now.layout.tops[index]) / now.scale) };
  }, []);
  const jump = useCallback(
    (pageNumber: number, spot?: RevealSpot) => {
      const from = placeNow();
      const target = clamp(pageNumber, 1, pageCount);
      reveal(target, spot);
      // A jump within the page leaves the place in sight: nothing to come back to.
      if (from === null || from.page === target) return;
      setTrail((t) => ({ back: [...t.back, from].slice(-TRAIL_LENGTH), forward: [], landed: target }));
    },
    [placeNow, reveal, pageCount],
  );
  const retrace = useCallback(
    (direction: "back" | "forward") => {
      const from = placeNow();
      const places = trail[direction];
      const to = places[places.length - 1];
      if (from === null || to === undefined) return;
      reveal(to.page, { y: to.y, aim: 0 });
      const other = direction === "back" ? "forward" : "back";
      setTrail({ ...trail, [direction]: places.slice(0, -1), [other]: [...trail[other], from], landed: to.page });
    },
    [placeNow, reveal, trail],
  );
  const goToPage = useCallback((pageNumber: number) => jump(pageNumber), [jump]);
  // Leaves some room above, so the mark is not stuck to the top edge.
  const goToPosition = useCallback((pageNumber: number, y: number) => jump(pageNumber, { y, aim: 0.25 }), [jump]);

  useImperativeHandle(
    ref,
    () => ({ goToPage, goToPosition, turnToPage, startCapture: () => setTool("capture"),
      stopCapture: () => setTool((current) => (current === "capture" ? "select" : current)),
    }),
    [goToPage, goToPosition, turnToPage],
  );

  const onCurrentPageChangeRef = useRef(onCurrentPageChange);
  onCurrentPageChangeRef.current = onCurrentPageChange;
  useEffect(() => onCurrentPageChangeRef.current(currentPage), [currentPage]);
  useEffect(() => onShownPagesChange(shownPages), [shownPages, onShownPagesChange]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      // Leave keys alone while the user types, for example in the page number box.
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable]")) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "d") {
        e.preventDefault();
        onToggleBookmark(currentPage);
        return;
      }
      if (e.metaKey && (e.key === "[" || e.key === "]")) {
        e.preventDefault();
        retrace(e.key === "[" ? "back" : "forward");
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

      const keyToPage: Record<string, number | null> = {
        ArrowLeft: turnsTo.previous,
        ArrowRight: turnsTo.next,
      };
      // In continuous mode these keys keep their normal job of scrolling.
      if (mode !== "continuous") {
        Object.assign(keyToPage, { PageUp: turnsTo.previous, PageDown: turnsTo.next, Home: 1, End: pageCount });
      }
      const target = keyToPage[e.key];
      if (target === undefined) return;
      // At either end of the book the key does nothing, and does not scroll instead.
      if (target === null) return e.preventDefault();
      e.preventDefault();
      turnToPage(target);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [currentPage, mode, pageCount, percent, turnToPage, turnsTo, retrace, annotations, onToggleBookmark]);

  if (sizes === null) return <CenteredMessage>ページを並べています…</CenteredMessage>;

  return (
    <div className="flex h-full flex-col">
      <ViewerToolbar
        title={title}
        currentPage={currentPage}
        pageCount={pageCount}
        pageLabels={pageLabels}
        mode={mode}
        zoom={zoom}
        percent={percent}
        onGoToPage={goToPage}
        onTurnToPage={turnToPage}
        turnsTo={turnsTo}
        onModeChange={setMode}
        onZoomChange={setZoom}
        readAloud={readAloud}
        bookmarked={bookmarkedPages.has(currentPage)}
        onToggleBookmark={() => onToggleBookmark(currentPage)}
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
      {/* Takes no room itself: what is in it floats over the top of the pages, right under the
          toolbar, wherever the toolbar ends. */}
      <div className="relative z-40 h-0">
        {readAloudPlayer}
        {/* Said on the page too, where the dragging happens: the button that starts framing is
            in the AI column, and nothing on the page showed that it had been pressed. */}
        {tool === "capture" && (
          <p
            role="status"
            className="bg-foreground text-background pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 rounded-full px-3 py-1 text-xs whitespace-nowrap shadow-lg"
          >
            AI に渡したい部分を、ドラッグして囲んでください
          </p>
        )}
      </div>
      <div
        ref={setScrollEl}
        className="min-h-0 flex-1 overflow-auto bg-neutral-200 [scrollbar-gutter:stable] dark:bg-neutral-800"
        style={{ padding: PAGE_PADDING_PX }}
      >
        {scale !== null &&
          laidOut !== null &&
          layout !== null &&
          (mode !== "continuous" ? (
            // One page, or an open book: a cover alone sits on the right as on a real book, a
            // last page alone on the left.
            <div
              className={cn("mx-auto flex items-start", firstShown === 1 ? "justify-end" : "justify-start")}
              style={pageBoxSize(laidOut[0], scale)}
            >
              {shownPages.map((n) => (
                <div
                  key={n}
                  data-page={n}
                  className="relative shrink-0 bg-white shadow-md"
                  style={pageBoxSize(sizes[n - 1], scale)}
                  // The translation and the AI follow one page. In an open book that is the
                  // one the reader last touched.
                  onPointerDownCapture={() => n !== currentPage && setCurrentPage(n)}
                >
                  <PdfPageCanvas
                    pdf={pdf}
                    pageNumber={n}
                    scale={scale}
                    search={search}
                    onGoToPage={goToPage}
                    onReveal={reveal}
                    annotations={annotationsFor(n)}
                    hovered={hovered?.pageNumber === n ? hovered : null}
                    onTextHover={onTextHover}
                  />
                </div>
              ))}
            </div>
          ) : (
            <ContinuousPages
              pdf={pdf}
              sizes={sizes}
              scale={scale}
              layout={layout}
              window={pageWindow}
              search={search}
              onGoToPage={goToPage}
              onReveal={reveal}
              annotationsFor={annotationsFor}
              hovered={hovered}
              onTextHover={onTextHover}
            />
          ))}
      </div>
      {/* The way back, at the bottom of the pages: a jump lands the reader somewhere new, and
          nothing else on screen says where they came from. Only near where the jump landed, so
          it is gone once they read on from there. */}
      {trail.landed !== null && Math.abs(currentPage - trail.landed) <= 1 && (trail.back.length > 0 || trail.forward.length > 0) && (
        <div className="relative z-40 h-0">
          <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 gap-2">
            {trail.back.length > 0 && (
              <Button size="sm" variant="secondary" className="rounded-full shadow-lg" title="飛ぶ前の場所に戻る (⌘[)" onClick={() => retrace("back")}>
                <ArrowLeft />
                {trail.back[trail.back.length - 1].page} ページに戻る
              </Button>
            )}
            {trail.forward.length > 0 && (
              <Button size="sm" variant="secondary" className="rounded-full shadow-lg" title="戻る前の場所に進む (⌘])" onClick={() => retrace("forward")}>
                {trail.forward[trail.forward.length - 1].page} ページに進む
                <ArrowRight />
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** A place in the book: a page, and how far down it the top of the screen was (page points). */
type Place = { page: number; y: number };
const NO_TRAIL = { back: [], forward: [], landed: null };
// More places than anyone retraces; the oldest are let go.
const TRAIL_LENGTH = 50;

// How long the size must hold still before pages are fitted to it again.
const RESIZE_SETTLE_MS = 120;

/**
 * The size of the element's visible area, excluding scroll bars. While it keeps changing (a
 * window or a column being dragged) the old size stays, and the new one is reported once it
 * settles: every new size means drawing the pages again, which is far too slow to do per frame.
 */
function useVisibleSize(el: HTMLElement | null): PageSize | null {
  const [size, setSize] = useState<PageSize | null>(null);
  useEffect(() => {
    if (!el) return;
    let timer: number | undefined;
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(measure, RESIZE_SETTLE_MS);
    });
    observer.observe(el);
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
    };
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
