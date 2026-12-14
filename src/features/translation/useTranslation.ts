import { useCallback, useEffect, useRef, useState } from "react";

import { canThink, listModels } from "@/lib/ai/ollama";
import { translateSentences } from "@/lib/ai/translate";
import {
  getPageTranslation,
  savePageTranslation,
  type TranslatedParagraph,
  type TranslatedSentence,
} from "@/lib/api/translations";
import type { PDFDocumentProxy } from "@/lib/pdf/pdfjs";
import { segmentPage } from "@/lib/pdf/pageSegments";

export type PageTranslationState =
  | { status: "loading" }
  | { status: "translating"; paragraphs: TranslatedParagraph[]; done: number }
  | { status: "done"; paragraphs: TranslatedParagraph[]; model: string }
  | { status: "error"; message: string };

const MODEL_KEY = "ai-model";

/**
 * Translations of the pages, saved so each page is translated once. The page on screen goes
 * first, then the next page is translated ahead, so turning the page usually finds it ready.
 */
export function useTranslation({
  pdf,
  documentId,
  currentPage,
  enabled,
}: {
  pdf: PDFDocumentProxy | null;
  documentId: number | null;
  currentPage: number;
  enabled: boolean;
}) {
  const [pages, setPages] = useState<Map<number, PageTranslationState>>(() => new Map());
  const queue = useRef<{ page: number; fresh: boolean }[]>([]);
  const working = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  const setPage = useCallback((page: number, state: PageTranslationState) => {
    setPages((prev) => new Map(prev).set(page, state));
  }, []);

  // Another book starts with nothing translated and nothing in the queue.
  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = new AbortController();
    queue.current = [];
    working.current = false;
    setPages(new Map());
    return () => abortRef.current?.abort();
  }, [pdf, documentId]);

  const translatePage = useCallback(
    async (page: number, fresh: boolean, signal: AbortSignal) => {
      if (!pdf || documentId === null) return;
      setPage(page, { status: "loading" });
      if (!fresh) {
        const saved = await getPageTranslation(documentId, page);
        if (signal.aborted) return;
        if (saved) {
          setPage(page, { status: "done", paragraphs: saved.data.paragraphs, model: saved.model });
          return;
        }
      }

      const model = await chooseModel();
      const skipThinking = await canThink(model).catch(() => false);
      const segments = await segmentPage(pdf, page);
      if (signal.aborted) return;
      const paragraphs: TranslatedParagraph[] = segments.map((p) => ({
        sentences: p.sentences.map((s): TranslatedSentence => ({ start: s.start, end: s.end, source: s.text, translation: "" })),
      }));
      setPage(page, { status: "translating", paragraphs, done: 0 });

      for (let i = 0; i < paragraphs.length; i++) {
        const sentences = paragraphs[i].sentences;
        const translations = await translateSentences({
          model,
          sentences: sentences.map((s) => s.source),
          skipThinking,
          signal,
        });
        if (signal.aborted) return;
        paragraphs[i] = { sentences: sentences.map((s, j) => ({ ...s, translation: translations[j] ?? "" })) };
        setPage(page, { status: "translating", paragraphs: [...paragraphs], done: i + 1 });
      }
      await savePageTranslation(documentId, page, model, { paragraphs });
      if (!signal.aborted) setPage(page, { status: "done", paragraphs, model });
    },
    [pdf, documentId, setPage],
  );

  const work = useCallback(async () => {
    if (working.current) return;
    working.current = true;
    const signal = abortRef.current!.signal;
    while (queue.current.length > 0 && !signal.aborted) {
      const { page, fresh } = queue.current.shift()!;
      try {
        await translatePage(page, fresh, signal);
      } catch (e) {
        if (!signal.aborted) setPage(page, { status: "error", message: String(e) });
      }
    }
    working.current = false;
  }, [translatePage, setPage]);

  const pagesRef = useRef(pages);
  pagesRef.current = pages;

  /** Puts a page in the queue, first or last, unless it is already done or on its way. */
  const request = useCallback(
    (page: number, first: boolean) => {
      if (!pdf || page < 1 || page > pdf.numPages) return;
      const state = pagesRef.current.get(page);
      if (state && state.status !== "error") return;
      queue.current = queue.current.filter((q) => q.page !== page);
      if (first) queue.current.unshift({ page, fresh: false });
      else queue.current.push({ page, fresh: false });
      void work();
    },
    [pdf, work],
  );

  useEffect(() => {
    if (!enabled) return;
    request(currentPage, true);
    request(currentPage + 1, false);
  }, [enabled, currentPage, request]);

  /** Translates a page again, for example after installing a better model. */
  const retranslate = useCallback(
    (page: number) => {
      queue.current = [{ page, fresh: true }, ...queue.current.filter((q) => q.page !== page)];
      void work();
    },
    [work],
  );

  return { pages, retranslate, retry: (page: number) => request(page, true) };
}

/** The model chosen in the AI panel if it is still installed, otherwise the first one. */
async function chooseModel(): Promise<string> {
  let models: string[];
  try {
    models = await listModels(AbortSignal.timeout(3000));
  } catch {
    throw new Error("Ollama is not running. Start it to translate (see the AI panel for setup).");
  }
  const saved = localStorage.getItem(MODEL_KEY);
  const model = saved && models.includes(saved) ? saved : models[0];
  if (!model) throw new Error("No AI model is installed in Ollama yet (see the AI panel for setup).");
  return model;
}
