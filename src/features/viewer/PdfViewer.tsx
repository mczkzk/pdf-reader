import { useCallback, useEffect, useRef, useState } from "react";

import { readDocumentFile, updateDocumentMetadata, type DocumentEntry } from "@/lib/api/documents";
import { loadPdf, readAuthor, type PDFDocumentProxy } from "@/lib/pdf/pdfjs";

import { ContinuousPages, type ContinuousPagesHandle } from "./ContinuousPages";
import { PdfPageCanvas } from "./PdfPageCanvas";
import { usePageSizes } from "./usePageSizes";
import { ViewerToolbar, type ViewMode } from "./ViewerToolbar";

type Props = {
  document: DocumentEntry;
  onMetadataSaved: (updated: DocumentEntry) => void;
};

type LoadState =
  | { status: "loading" }
  | { status: "ready"; pdf: PDFDocumentProxy }
  | { status: "error"; message: string };

const DEFAULT_SCALE = 1.25;

export function PdfViewer({ document, onMetadataSaved }: Props) {
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const { id, pageCount } = document;

  useEffect(() => {
    let cancelled = false;
    let destroy: (() => Promise<void>) | null = null;
    setState({ status: "loading" });

    (async () => {
      try {
        const bytes = await readDocumentFile(id);
        const loaded = await loadPdf(bytes);
        destroy = loaded.destroy;
        if (cancelled) {
          await loaded.destroy();
          return;
        }
        setState({ status: "ready", pdf: loaded.pdf });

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
  return <ReadyViewer pdf={state.pdf} title={document.title} />;
}

function ReadyViewer({ pdf, title }: { pdf: PDFDocumentProxy; title: string }) {
  const [currentPage, setCurrentPage] = useState(1);
  const [mode, setMode] = useState<ViewMode>("single");
  const continuousRef = useRef<ContinuousPagesHandle>(null);
  const singleScrollRef = useRef<HTMLDivElement>(null);
  const sizes = usePageSizes(pdf);
  const pageCount = pdf.numPages;

  const goToPage = useCallback(
    (pageNumber: number) => {
      const target = Math.min(Math.max(pageNumber, 1), pageCount);
      setCurrentPage(target);
      if (mode === "continuous") continuousRef.current?.scrollToPage(target);
      // A new page in single mode starts at its top, like turning a page in a book.
      else singleScrollRef.current?.scrollTo({ top: 0 });
    },
    [mode, pageCount],
  );

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      // Leave keys alone while the user types, for example in the page number box.
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, [contenteditable]")) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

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
  }, [currentPage, mode, pageCount, goToPage]);

  return (
    <div className="flex h-full flex-col">
      <ViewerToolbar
        title={title}
        currentPage={currentPage}
        pageCount={pageCount}
        mode={mode}
        onGoToPage={goToPage}
        onModeChange={setMode}
      />
      <div className="min-h-0 flex-1">
        {mode === "single" ? (
          <div
            ref={singleScrollRef}
            className="flex h-full justify-center overflow-auto bg-neutral-200 p-6 dark:bg-neutral-800"
          >
            <PdfPageCanvas pdf={pdf} pageNumber={currentPage} scale={DEFAULT_SCALE} />
          </div>
        ) : sizes === null ? (
          <CenteredMessage>Laying out pages…</CenteredMessage>
        ) : (
          <ContinuousPages
            ref={continuousRef}
            pdf={pdf}
            sizes={sizes}
            scale={DEFAULT_SCALE}
            initialPage={currentPage}
            onCurrentPageChange={setCurrentPage}
          />
        )}
      </div>
    </div>
  );
}

function CenteredMessage({ children, tone }: { children: React.ReactNode; tone?: "error" }) {
  return (
    <div className="flex h-full items-center justify-center p-6">
      <p className={tone === "error" ? "text-destructive text-sm" : "text-muted-foreground text-sm"}>{children}</p>
    </div>
  );
}
