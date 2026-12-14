import { useCallback, useEffect, useRef, useState } from "react";

import { canThink, listModels } from "@/lib/ai/ollama";
import { summarizeChapter } from "@/lib/ai/summarize";
import { explainExpressions, translateParagraph } from "@/lib/ai/translate";
import { getSummary, listSummaries, saveSummary } from "@/lib/api/summaries";
import {
  getPageTranslation,
  listTranslatedPages,
  savePageTranslation,
  type ExpressionNote,
  type TranslatedParagraph,
  type TranslatedSentence,
  type TranslationData,
} from "@/lib/api/translations";
import { listChapters, type Chapter, type OutlineItem } from "@/lib/pdf/outline";
import { segmentPage } from "@/lib/pdf/pageSegments";
import type { PDFDocumentProxy } from "@/lib/pdf/pdfjs";
import { getPageText } from "@/lib/pdf/textSearch";

export type PageTranslationState =
  | { status: "loading" }
  | { status: "translating"; paragraphs: TranslatedParagraph[]; done: number }
  | { status: "done"; data: TranslationData; model: string; writingNotes: boolean }
  | { status: "error"; message: string };

export type WorkerProgress = {
  translatedPages: number;
  pageCount: number;
  summarizedChapters: number;
  chapterCount: number;
  /** What is being worked on now, for the status line. */
  working: string | null;
  paused: boolean;
  /** Set when Ollama cannot be reached; the worker tries again every so often. */
  offline: boolean;
};

type Task =
  | { kind: "translate"; page: number; fresh: boolean }
  | { kind: "notes"; page: number }
  | { kind: "summary"; chapter: Chapter };

const PAUSED_KEY = "background-ai-paused";
const MODEL_KEY = "ai-model";
const OFFLINE_RETRY_MS = 15000;
const BUSY_CHECK_MS = 500;

/**
 * Prepares a book with the local AI while it is open, one job at a time:
 * 1. the page on screen and the next one, translated with notes on hard English, when the
 *    translation is open (these never wait);
 * 2. a summary of every chapter;
 * 3. the translation of every other page, from the reader's position onward.
 * Everything is saved, so each job is done once, and the next visit continues where this one
 * stopped. Background work (2 and 3) waits while the reader is talking to the AI, and can be
 * paused.
 */
export function useBookWorker({
  pdf,
  documentId,
  outline,
  currentPage,
  translationOpen,
  isChatBusy,
}: {
  pdf: PDFDocumentProxy | null;
  documentId: number | null;
  outline: OutlineItem[] | null;
  currentPage: number;
  translationOpen: boolean;
  isChatBusy: () => boolean;
}) {
  const [pages, setPages] = useState<Map<number, PageTranslationState>>(() => new Map());
  const [paused, setPausedState] = useState(() => localStorage.getItem(PAUSED_KEY) === "true");
  const [progress, setProgress] = useState<Omit<WorkerProgress, "paused">>({
    translatedPages: 0,
    pageCount: 0,
    summarizedChapters: 0,
    chapterCount: 0,
    working: null,
    offline: false,
  });

  const translated = useRef(new Set<number>());
  const summarized = useRef(new Set<string>());
  const chapters = useRef<Chapter[]>([]);
  // Jobs that failed for a reason other than Ollama being away are not retried in the background,
  // so one broken page cannot stop the rest.
  const failed = useRef(new Set<string>());
  const urgent = useRef<Task[]>([]);
  const wake = useRef<(() => void) | null>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const currentPageRef = useRef(currentPage);
  currentPageRef.current = currentPage;
  const isChatBusyRef = useRef(isChatBusy);
  isChatBusyRef.current = isChatBusy;
  const pagesRef = useRef(pages);
  pagesRef.current = pages;

  const setPage = useCallback((page: number, state: PageTranslationState) => {
    setPages((prev) => new Map(prev).set(page, state));
  }, []);

  const countProgress = useCallback((working: string | null, offline = false) => {
    setProgress((prev) => ({
      ...prev,
      translatedPages: translated.current.size,
      summarizedChapters: chapters.current.filter((c) => summarized.current.has(chapterKey(c))).length,
      working,
      offline,
    }));
  }, []);

  const setPaused = useCallback((value: boolean) => {
    localStorage.setItem(PAUSED_KEY, String(value));
    setPausedState(value);
    if (!value) wake.current?.();
  }, []);

  const schedule = useCallback((tasks: Task[]) => {
    const keys = new Set(tasks.map(taskKey));
    urgent.current = [...tasks, ...urgent.current.filter((t) => !keys.has(taskKey(t)))];
    wake.current?.();
  }, []);

  useEffect(() => {
    setPages(new Map());
    if (!pdf || documentId === null) return;
    const controller = new AbortController();
    const signal = controller.signal;
    translated.current = new Set();
    summarized.current = new Set();
    failed.current = new Set();
    urgent.current = [];
    chapters.current = outline ? listChapters(outline, pdf.numPages) : [];

    const translatePage = async (page: number, fresh: boolean, ai: Ai) => {
      if (!fresh) {
        const saved = await getPageTranslation(documentId, page);
        if (signal.aborted) return;
        if (saved) {
          translated.current.add(page);
          setPage(page, { status: "done", data: saved.data, model: saved.model, writingNotes: false });
          return;
        }
      }
      const segments = await segmentPage(pdf, page);
      const paragraphs: TranslatedParagraph[] = segments.map((p) => ({
        sentences: p.sentences.map((s): TranslatedSentence => ({ start: s.start, end: s.end, source: s.text, translation: "" })),
      }));
      const shown = () => pagesRef.current.has(page) || page === currentPageRef.current;
      if (shown()) setPage(page, { status: "translating", paragraphs, done: 0 });
      for (let i = 0; i < paragraphs.length; i++) {
        const sentences = paragraphs[i].sentences;
        const translations = await translateParagraph({
          model: ai.model,
          sentences: sentences.map((s) => s.source),
          skipThinking: ai.skipThinking,
          signal,
        });
        if (signal.aborted) return;
        paragraphs[i] = { sentences: sentences.map((s, j) => ({ ...s, translation: translations[j] ?? "" })) };
        if (shown()) setPage(page, { status: "translating", paragraphs: [...paragraphs], done: i + 1 });
      }
      const data: TranslationData = { paragraphs };
      await savePageTranslation(documentId, page, ai.model, data);
      translated.current.add(page);
      if (shown()) setPage(page, { status: "done", data, model: ai.model, writingNotes: false });
    };

    const writeNotes = async (page: number, ai: Ai) => {
      const saved = await getPageTranslation(documentId, page);
      if (!saved || saved.data.notes || signal.aborted) return;
      setPage(page, { status: "done", data: saved.data, model: saved.model, writingNotes: true });
      const pageText = await getPageText(pdf, page);
      const sentences = saved.data.paragraphs.flatMap((p) => p.sentences);
      const notes = await explainExpressions({
        model: ai.model,
        text: saved.data.paragraphs.map((p) => p.sentences.map((s) => s.source).join(" ")).join("\n\n"),
        skipThinking: ai.skipThinking,
        signal,
      });
      if (signal.aborted) return;
      const data: TranslationData = { ...saved.data, notes: notes.map((n) => ({ ...n, ...locate(n, sentences, pageText) })) };
      await savePageTranslation(documentId, page, saved.model, data);
      setPage(page, { status: "done", data, model: saved.model, writingNotes: false });
    };

    const writeSummary = async (chapter: Chapter, ai: Ai) => {
      // The reader may have asked for it in the AI tab meanwhile.
      if (await getSummary(documentId, chapter.firstPage, chapter.lastPage)) {
        summarized.current.add(chapterKey(chapter));
        return;
      }
      const pageNumbers = Array.from({ length: chapter.lastPage - chapter.firstPage + 1 }, (_, i) => chapter.firstPage + i);
      const text = await summarizeChapter({
        model: ai.model,
        title: chapter.title,
        pages: await Promise.all(pageNumbers.map((n) => getPageText(pdf, n))),
        skipThinking: ai.skipThinking,
        signal,
        onProgress: () => {},
      });
      if (signal.aborted) return;
      await saveSummary(documentId, { ...chapter, model: ai.model, text });
      summarized.current.add(chapterKey(chapter));
    };

    const nextBackgroundTask = (): Task | null => {
      const chapter = chapters.current.find(
        (c) => !summarized.current.has(chapterKey(c)) && !failed.current.has(`summary:${chapterKey(c)}`),
      );
      if (chapter) return { kind: "summary", chapter };
      // From the reader's position to the end, then the pages before it.
      const start = currentPageRef.current;
      for (let i = 0; i < pdf.numPages; i++) {
        const page = ((start - 1 + i) % pdf.numPages) + 1;
        if (!translated.current.has(page) && !failed.current.has(`translate:${page}`)) {
          return { kind: "translate", page, fresh: false };
        }
      }
      return null;
    };

    const idle = (ms?: number) =>
      new Promise<void>((resolve) => {
        const done = () => {
          wake.current = null;
          window.clearTimeout(timer);
          resolve();
        };
        const timer = ms === undefined ? undefined : window.setTimeout(done, ms);
        wake.current = done;
        signal.addEventListener("abort", done, { once: true });
      });

    (async () => {
      const [donePages, doneSummaries] = await Promise.all([
        listTranslatedPages(documentId).catch(() => []),
        listSummaries(documentId).catch(() => []),
      ]);
      if (signal.aborted) return;
      translated.current = new Set(donePages);
      summarized.current = new Set(doneSummaries.map(chapterKey));
      setProgress((prev) => ({ ...prev, pageCount: pdf.numPages, chapterCount: chapters.current.length }));
      countProgress(null);

      while (!signal.aborted) {
        const fromReader = urgent.current.shift();
        // Background work gives way to the reader's own questions to the AI.
        if (!fromReader && isChatBusyRef.current()) {
          await idle(BUSY_CHECK_MS);
          continue;
        }
        const task = fromReader ?? (pausedRef.current ? null : nextBackgroundTask());
        if (!task) {
          countProgress(null);
          await idle();
          continue;
        }

        let ai: Ai;
        try {
          ai = await chooseModel();
        } catch {
          if (fromReader) urgent.current.unshift(fromReader);
          if (task.kind === "translate" && fromReader) {
            setPage(task.page, { status: "error", message: "Ollama が動いていません。起動すると続きから翻訳します。" });
          }
          countProgress(null, true);
          await idle(OFFLINE_RETRY_MS);
          continue;
        }

        countProgress(describe(task));
        try {
          if (task.kind === "translate") await translatePage(task.page, task.fresh, ai);
          else if (task.kind === "notes") await writeNotes(task.page, ai);
          else await writeSummary(task.chapter, ai);
        } catch (e) {
          if (signal.aborted) break;
          failed.current.add(taskKey(task));
          if (task.kind === "translate") setPage(task.page, { status: "error", message: String(e) });
          if (task.kind === "notes") {
            const state = pagesRef.current.get(task.page);
            if (state?.status === "done") setPage(task.page, { ...state, writingNotes: false });
          }
        }
        countProgress(null);
      }
    })();

    return () => controller.abort();
  }, [pdf, documentId, outline, setPage, countProgress]);

  // The page on screen and the next one come first while the translation is open.
  useEffect(() => {
    if (!translationOpen || !pdf) return;
    const next = Math.min(currentPage + 1, pdf.numPages);
    const tasks: Task[] = [];
    for (const page of new Set([currentPage, next])) {
      const state = pagesRef.current.get(page);
      if (!state || state.status === "error") tasks.push({ kind: "translate", page, fresh: false });
      if (!(state?.status === "done" && state.data.notes)) tasks.push({ kind: "notes", page });
    }
    schedule(tasks);
  }, [translationOpen, currentPage, pdf, schedule]);

  const retranslate = useCallback(
    (page: number) => {
      failed.current.delete(`translate:${page}`);
      schedule([
        { kind: "translate", page, fresh: true },
        { kind: "notes", page },
      ]);
    },
    [schedule],
  );

  const retry = useCallback(
    (page: number) => {
      failed.current.delete(`translate:${page}`);
      schedule([
        { kind: "translate", page, fresh: false },
        { kind: "notes", page },
      ]);
    },
    [schedule],
  );

  return { pages, retranslate, retry, progress: { ...progress, paused } as WorkerProgress, setPaused };
}

type Ai = { model: string; skipThinking: boolean };

/** The model chosen in the AI tab if it is still installed, otherwise the first one. */
async function chooseModel(): Promise<Ai> {
  const models = await listModels(AbortSignal.timeout(3000));
  const saved = localStorage.getItem(MODEL_KEY);
  const model = saved && models.includes(saved) ? saved : models[0];
  if (!model) throw new Error("no model installed");
  return { model, skipThinking: await canThink(model).catch(() => false) };
}

function chapterKey(c: { firstPage: number; lastPage: number }): string {
  return `${c.firstPage}-${c.lastPage}`;
}

function taskKey(task: Task): string {
  return task.kind === "summary" ? `summary:${chapterKey(task.chapter)}` : `${task.kind}:${task.page}`;
}

function describe(task: Task): string {
  if (task.kind === "translate") return `${task.page} ページを翻訳中`;
  if (task.kind === "notes") return `${task.page} ページの英語の解説を作成中`;
  return `「${task.chapter.title}」を要約中`;
}

/**
 * Where an expression the model quoted is in the page text, so it can be marked on the page.
 * The model may change case or spacing, so the search ignores both.
 */
function locate(note: ExpressionNote, sentences: TranslatedSentence[], pageText: string): { start?: number; end?: number } {
  const wanted = note.expression.trim().toLowerCase().replace(/\s+/g, " ");
  for (const s of sentences) {
    const text = pageText.slice(s.start, s.end).toLowerCase().replace(/\s/g, " ");
    const at = text.indexOf(wanted);
    if (at !== -1) return { start: s.start + at, end: s.start + at + wanted.length };
  }
  return {};
}
