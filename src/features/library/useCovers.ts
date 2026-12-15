import { useCallback, useEffect, useRef, useState } from "react";

import { listCovers, saveCover } from "@/lib/api/covers";
import { readDocumentFile, type DocumentEntry } from "@/lib/api/documents";
import { coverPicture } from "@/lib/pdf/cover";
import { loadPdf, type PDFDocumentProxy } from "@/lib/pdf/pdfjs";

// Books that were never opened get their cover while nothing else is going on: making one
// means reading the whole file, so they are done one at a time, with a rest in between.
const REST_BEFORE_NEXT_MS = 3000;

/**
 * The picture of each book's first page, for the library. A cover is drawn once and saved:
 * when its book is opened, or in the background for books not opened yet.
 */
export function useCovers(documents: DocumentEntry[]) {
  // `null` until the saved covers are read, so none is drawn again in the meantime.
  const [covers, setCovers] = useState<Map<number, string> | null>(null);
  // Being drawn, or failed once: not tried again until the app starts again.
  const tried = useRef(new Set<number>());

  const reload = useCallback(async () => {
    try {
      const saved = await listCovers();
      setCovers(new Map(saved.map((cover) => [cover.documentId, cover.image])));
    } catch (e) {
      // The library works without covers.
      console.error("Could not read the covers", e);
      setCovers(new Map());
    }
    tried.current.clear();
  }, []);
  useEffect(() => void reload(), [reload]);

  const known = useRef(covers);
  known.current = covers;

  const keep = useCallback(async (documentId: number, pdf: PDFDocumentProxy) => {
    const image = await coverPicture(pdf);
    await saveCover(documentId, image);
    setCovers((before) => new Map(before ?? []).set(documentId, image));
  }, []);

  /** Called with a book that has just been opened: its cover is made if it has none. */
  const ensure = useCallback(
    (documentId: number, pdf: PDFDocumentProxy) => {
      if (known.current === null || known.current.has(documentId) || tried.current.has(documentId)) return;
      tried.current.add(documentId);
      keep(documentId, pdf).catch((e) => console.error("Could not make the cover", e));
    },
    [keep],
  );

  /** The book now points at another file, so its cover is drawn again when it is opened. */
  const forget = useCallback((documentId: number) => {
    tried.current.delete(documentId);
    setCovers((before) => {
      if (!before?.has(documentId)) return before;
      const next = new Map(before);
      next.delete(documentId);
      return next;
    });
  }, []);

  // One book without a cover at a time. Saving its cover changes `covers`, which starts the
  // wait for the next one.
  useEffect(() => {
    if (covers === null) return;
    const next = documents.find((doc) => doc.fileExists && !covers.has(doc.id) && !tried.current.has(doc.id));
    if (!next) return;
    const timer = setTimeout(async () => {
      if (tried.current.has(next.id)) return;
      tried.current.add(next.id);
      try {
        const loaded = await loadPdf(await readDocumentFile(next.id));
        try {
          await keep(next.id, loaded.pdf);
        } finally {
          await loaded.destroy();
        }
      } catch (e) {
        console.error("Could not make the cover", e);
        // Nothing changed that would start the next one, so say so.
        setCovers((before) => (before ? new Map(before) : before));
      }
    }, REST_BEFORE_NEXT_MS);
    return () => clearTimeout(timer);
  }, [covers, documents, keep]);

  return { covers, ensure, forget, reload };
}
