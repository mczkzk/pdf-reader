import { useEffect, useState } from "react";

import { readDocumentFile, updateDocumentMetadata, type DocumentEntry } from "@/lib/api/documents";
import { loadPdf, readAuthor, type PDFDocumentProxy } from "@/lib/pdf/pdfjs";

import { PdfPageCanvas } from "./PdfPageCanvas";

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
  return (
    <div className="flex h-full flex-col">
      <div className="text-muted-foreground border-b px-4 py-2 text-xs">
        {document.title} · {state.pdf.numPages} pages
      </div>
      <div className="flex flex-1 justify-center overflow-auto bg-neutral-200 p-6 dark:bg-neutral-800">
        <PdfPageCanvas pdf={state.pdf} pageNumber={1} scale={DEFAULT_SCALE} />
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
