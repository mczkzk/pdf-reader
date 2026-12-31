import { useCallback, useEffect, useRef, useState } from "react";

import { MAC, translateFast } from "@/lib/ai/fastTranslate";
import { chooseModel, OllamaError, type Ai } from "@/lib/ai/ollama";
import { explainExpressions } from "@/lib/ai/translate";
import { macCanTranslate } from "@/lib/api/macTranslation";
import { listSummaries } from "@/lib/api/summaries";
import {
  getPageTranslation,
  listTranslatedPages,
  savePageTranslation,
  type ExpressionNote,
  type TranslatedParagraph,
  type TranslatedSentence,
  type TranslationData,
} from "@/lib/api/translations";
import { readerMessage } from "@/lib/errors";
import { chapterKey, listChapters, type Chapter, type OutlineItem } from "@/lib/pdf/outline";
import { isJapanese } from "@/lib/pdf/language";
import type { BookLanguage } from "@/lib/api/documents";
import { segmentPage } from "@/lib/pdf/pageSegments";
import type { PDFDocumentProxy } from "@/lib/pdf/pdfjs";
import { getPageText } from "@/lib/pdf/textSearch";

import type { SummaryWork } from "@/features/outline/ChapterSummary";

import { chapterSummary } from "./chapterSummary";

export type PageTranslationState =
  | { status: "translating"; paragraphs: TranslatedParagraph[]; done: number }
  | { status: "done"; data: TranslationData; model: string; writingNotes: boolean; notesMessage?: string }
  | { status: "error"; message: string };

export type WorkerProgress = {
  /** False for a Japanese book: only chapter summaries are prepared for it. */
  translates: boolean;
  translatedPages: number;
  pageCount: number;
  summarizedChapters: number;
  chapterCount: number;
  /** What is being worked on now, for the status line. */
  working: string | null;
  paused: boolean;
  /** Why nothing can be translated, when that is so; the worker tries again every so often. */
  unavailable: string | null;
};

export type PageLanguage = "english" | "japanese";

type Task =
  // `as`: the language the reader says the page is in, where the app's guess was wrong.
  | { kind: "translate"; page: number; fresh: boolean; as?: PageLanguage }
  | { kind: "notes"; page: number }
  | { kind: "summary"; chapter: Chapter; fresh?: boolean };

const PAUSED_KEY = "background-ai-paused";
// A "chapter" longer than this is usually a whole book whose table of contents has one entry.
// Summarizing it would keep the AI busy for hours before any page is translated, so the
// background leaves it alone; the reader can still ask for it in the table of contents.
const MAX_BACKGROUND_CHAPTER_PAGES = 100;
const OFFLINE_RETRY_MS = 15000;
const BUSY_CHECK_MS = 500;

/**
 * Prepares a book while it is open, one job at a time. The Mac translates where it can, the local
 * AI does the rest; without the AI, translating still goes on.
 * 1. the page on screen and the next one, translated with notes on hard English, when the
 *    translation is open. Work done only to get ahead is dropped for these (see `schedule`),
 *    so they wait at most for a job the reader asked for themselves;
 * 2. a summary of every chapter;
 * 3. the translation of every other page, from the reader's position onward.
 * Everything is saved, so each job is done once, and the next visit continues where this one
 * stopped. No new background job (2 and 3) starts while the reader is talking to the AI (one
 * already under way is finished), and background work can be
 * paused.
 */
export function useBookWorker({
  pdf,
  documentId,
  bookLanguage,
  translateEveryPage,
  outline,
  shownPages,
  translationOpen,
  isChatBusy,
  kindleTranslating,
}: {
  pdf: PDFDocumentProxy | null;
  documentId: number | null;
  /** The language the book is in (`null`: not looked at yet). A Japanese book is not translated. */
  bookLanguage: BookLanguage | null;
  /**
   * The reader said the book is in English: then no page is left out for looking Japanese,
   * which is what the app does on its own in a book it took for English itself.
   */
  translateEveryPage: boolean;
  outline: OutlineItem[] | null;
  /** The pages on screen together: one, or the two of an open book. */
  shownPages: number[];
  translationOpen: boolean;
  isChatBusy: () => boolean;
  /**
   * A Kindle page is being translated in the other window. The AI takes one request at a time, so
   * each paragraph there would wait behind a job here (a chapter summary: about a minute).
   */
  kindleTranslating: boolean;
}) {
  // The first page on screen: it is translated with the one after it, which in an open book is
  // the page beside it.
  const currentPage = shownPages[0];
  const [pages, setPages] = useState<Map<number, PageTranslationState>>(() => new Map());
  const [paused, setPausedState] = useState(() => localStorage.getItem(PAUSED_KEY) === "true");
  const [progress, setProgress] = useState<Omit<WorkerProgress, "paused" | "translates">>({
    translatedPages: 0,
    pageCount: 0,
    summarizedChapters: 0,
    chapterCount: 0,
    working: null,
    unavailable: null,
  });

  // For the summary shown with the table of contents: which chapter is being written, or why
  // it could not be, and a count that goes up with every summary saved.
  const [summaryWork, setSummaryWork] = useState<SummaryWork | null>(null);
  const [summariesSaved, setSummariesSaved] = useState(0);

  const translated = useRef(new Set<number>());
  const summarized = useRef(new Set<string>());
  const chapters = useRef<Chapter[]>([]);
  // Jobs that failed for a reason other than Ollama being away are not retried in the background,
  // so one broken page cannot stop the rest.
  const failed = useRef(new Set<string>());
  const urgent = useRef<Task[]>([]);
  // Until when jobs that need the AI wait, after it could not be reached.
  const aiAwayUntil = useRef(0);
  const wake = useRef<(() => void) | null>(null);
  // The job under way when it may be dropped for something the reader needs sooner: a page
  // translated only to get ahead, or notes for a page (the reader may have turned away from it).
  const droppable = useRef<{ task: Task; background: boolean; stop: () => void } | null>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const currentPageRef = useRef(currentPage);
  currentPageRef.current = currentPage;
  const shownPagesRef = useRef(shownPages);
  shownPagesRef.current = shownPages;
  const isChatBusyRef = useRef(isChatBusy);
  isChatBusyRef.current = isChatBusy;
  const kindleTranslatingRef = useRef(kindleTranslating);
  kindleTranslatingRef.current = kindleTranslating;
  const pagesRef = useRef(pages);
  pagesRef.current = pages;

  const setPage = useCallback((page: number, state: PageTranslationState) => {
    setPages((prev) => new Map(prev).set(page, state));
  }, []);

  /** Back to "nothing known about this page", so it is looked up or translated afresh. */
  const forgetPage = useCallback((page: number) => {
    setPages((prev) => {
      if (!prev.has(page)) return prev;
      const next = new Map(prev);
      next.delete(page);
      return next;
    });
  }, []);

  const countProgress = useCallback((working: string | null, unavailable: string | null = null) => {
    setProgress((prev) => ({
      ...prev,
      translatedPages: translated.current.size,
      summarizedChapters: chapters.current.filter((c) => summarized.current.has(chapterKey(c))).length,
      working,
      unavailable,
    }));
  }, []);

  const setPaused = useCallback((value: boolean) => {
    localStorage.setItem(PAUSED_KEY, String(value));
    setPausedState(value);
    if (!value) wake.current?.();
  }, []);

  // The pages the reader is waiting for now replace the pages they were waiting for before:
  // pages only scrolled past are left to the background (which translates them, without notes),
  // instead of each queueing a translation and notes ahead of everything else. What the reader
  // asked for with a button (a chapter summary, a page translated again) is not replaced: it
  // would be dropped without a word, and look as if the button had done nothing.
  const schedule = useCallback((tasks: Task[]) => {
    const asked = urgent.current.filter(
      (task) =>
        (task.kind === "summary" || (task.kind === "translate" && task.fresh)) &&
        !tasks.some((other) => taskKey(other) === taskKey(task)),
    );
    urgent.current = [...tasks, ...asked];
    // A page translated ahead takes a quarter of a minute, notes on a page most of a minute, a
    // chapter summary several minutes. The reader's own page should not wait for those:
    // - work done only to get ahead (a page, a summary) is dropped when a page needs
    //   translating, and done again when its turn comes;
    // - notes for a page the reader has left are dropped, and written if they come back to it.
    // A job that is itself one of the things now asked for is left to finish, and so is a
    // translation of a page the reader is now on: starting it over would only take longer.
    const running = droppable.current;
    if (running && tasks.length > 0) {
      const job = running.task;
      const stillWanted = tasks.some(
        (task) =>
          taskKey(task) === taskKey(job) ||
          (job.kind === "translate" && task.kind !== "summary" && task.page === job.page),
      );
      const pageWaiting = tasks.some((task) => task.kind === "translate");
      if (!stillWanted && (!running.background || pageWaiting)) running.stop();
    }
    aiAwayUntil.current = 0;
    wake.current?.();
  }, []);

  useEffect(() => {
    setPages(new Map());
    // At once, not on the next draw: the step below that shows the page on screen runs right
    // after this one, and must not take what is left of the old pages for the new ones (a page
    // "not translated" in a book the reader has just said is in English).
    pagesRef.current = new Map();
    // Nothing is done before the book's language is known (the viewer looks at it on first
    // open): translating in the meantime would translate a Japanese book.
    if (!pdf || documentId === null || bookLanguage === null) return;
    const controller = new AbortController();
    const signal = controller.signal;
    translated.current = new Set();
    summarized.current = new Set();
    failed.current = new Set();
    urgent.current = [];
    setSummaryWork(null);

    const translatePage = async (page: number, fresh: boolean, ai: Ai | null, job: AbortSignal, as?: PageLanguage) => {
      const shown = () => pagesRef.current.has(page) || shownPagesRef.current.includes(page);
      let model = ai?.model ?? MAC;
      const saved = await getPageTranslation(documentId, page);
      if (job.aborted) return;
      // What the reader said about this page's language stands, now and when it is done again.
      // Only without that does the app guess: books mix languages, so each page is looked at.
      const byReader: PageLanguage | undefined =
        as ?? (saved?.data.languageByReader ? (saved.data.alreadyJapanese ? "japanese" : "english") : undefined);
      // A page in Japanese is only marked as such: there is nothing to translate into Japanese.
      // In a Japanese book that is every page, also the ones that are all code; in any other
      // book, the pages that are in Japanese themselves.
      const japanese = byReader
        ? byReader === "japanese"
        : await takenForJapanese(pdf, page, { bookLanguage, translateEveryPage });
      if (job.aborted) return;
      if (!fresh) {
        // What was saved under another idea of the page's language is not shown as it is: a
        // "translation" of a Japanese page, or a page left out of a book since found to be in
        // English.
        if (saved && (byReader || japanese === (saved.data.alreadyJapanese ?? false))) {
          translated.current.add(page);
          setPage(page, { status: "done", data: saved.data, model: saved.model, writingNotes: false });
          return;
        }
      }
      if (japanese) {
        // With empty notes, so none are asked for later either.
        const data: TranslationData = { paragraphs: [], notes: [], alreadyJapanese: true, ...(byReader && { languageByReader: true }) };
        // A guess (about the page or the whole book) never takes the place of a translation
        // that is already saved: the page is only shown as not translated. Translating a book
        // takes the local AI hours, and the reader may say the guess was wrong, or change
        // their mind about the book, and must then find the translations still there.
        const keepsTranslation = !byReader && saved !== null && !saved.data.alreadyJapanese;
        if (!keepsTranslation) await savePageTranslation(documentId, page, model, data);
        translated.current.add(page);
        if (shown()) setPage(page, { status: "done", data, model, writingNotes: false });
        return;
      }
      const segments = await segmentPage(pdf, page);
      const paragraphs: TranslatedParagraph[] = segments.map((p) => ({
        sentences: p.sentences.map((s): TranslatedSentence => ({ start: s.start, end: s.end, source: s.text, translation: "" })),
      }));
      if (shown()) setPage(page, { status: "translating", paragraphs, done: 0 });
      for (let i = 0; i < paragraphs.length; i++) {
        const sentences = paragraphs[i].sentences;
        const result = await translateFast(sentences.map((s) => s.source), job, ai);
        const { translations } = result;
        model = result.model;
        paragraphs[i] = { sentences: sentences.map((s, j) => ({ ...s, translation: translations[j] ?? "" })) };
        if (shown()) setPage(page, { status: "translating", paragraphs: [...paragraphs], done: i + 1 });
      }
      const data: TranslationData = { paragraphs, ...(byReader && { languageByReader: true }) };
      await savePageTranslation(documentId, page, model, data);
      translated.current.add(page);
      if (shown()) setPage(page, { status: "done", data, model, writingNotes: false });
    };

    const writeNotes = async (page: number, ai: Ai, job: AbortSignal) => {
      const saved = await getPageTranslation(documentId, page);
      if (!saved || saved.data.notes || job.aborted) return;
      // A translation kept from before the page was taken for Japanese is not shown, so it gets
      // no notes either: writing them would put it back on screen.
      if (!saved.data.languageByReader && (await takenForJapanese(pdf, page, { bookLanguage, translateEveryPage }))) return;
      if (job.aborted) return;
      setPage(page, { status: "done", data: saved.data, model: saved.model, writingNotes: true });
      const pageText = await getPageText(pdf, page);
      const sentences = saved.data.paragraphs.flatMap((p) => p.sentences);
      // A page with nothing to read is not sent at all. Asked about nothing, the AI hands back
      // the examples from its instructions ("come up with", "whereas") as if they were found.
      const notes =
        sentences.length === 0
          ? []
          : await explainExpressions({
              model: ai.model,
              text: saved.data.paragraphs.map((p) => p.sentences.map((s) => s.source).join(" ")).join("\n\n"),
              skipThinking: ai.skipThinking,
              signal: job,
            });
      if (job.aborted) return;
      // Only notes whose expression really is on the page are kept, for the same reason: the
      // AI was told to copy it from the text, so one that is not there was made up.
      const data: TranslationData = {
        ...saved.data,
        notes: notes.map((n) => ({ ...n, ...locate(n, sentences, pageText) })).filter((n) => n.start !== undefined),
      };
      await savePageTranslation(documentId, page, saved.model, data);
      setPage(page, { status: "done", data, model: saved.model, writingNotes: false });
    };

    const writeSummary = async (chapter: Chapter, ai: Ai, fresh: boolean, job: AbortSignal) => {
      setSummaryWork({ chapter: chapterKey(chapter), status: "writing" });
      await chapterSummary({ documentId, chapter, readPage: (n) => getPageText(pdf, n), ...ai, signal: job, fresh });
      summarized.current.add(chapterKey(chapter));
      setSummaryWork(null);
      setSummariesSaved((n) => n + 1);
    };

    const nextBackgroundTask = (withAi: boolean): Task | null => {
      const chapter = withAi && chapters.current.find(
        (c) => !summarized.current.has(chapterKey(c)) && !failed.current.has(`summary:${chapterKey(c)}`),
      );
      if (chapter) return { kind: "summary", chapter };
      // A Japanese book has no pages to translate. (Going over them only to mark each as "not
      // translated" kept the progress counting up for hours with nothing to show for it.)
      if (bookLanguage === "japanese") return null;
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
          signal.removeEventListener("abort", done);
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
      setProgress((prev) => ({ ...prev, pageCount: pdf.numPages }));
      countProgress(null);

      while (!signal.aborted) {
        const macTranslates = await macCanTranslate().catch(() => false);
        if (signal.aborted) break;
        const needsAi = (task: Task) => task.kind !== "translate" || !macTranslates;
        // With the AI away, what the Mac can do goes on past what has to wait for it.
        const withAi = !macTranslates || Date.now() >= aiAwayUntil.current;
        const next = urgent.current.findIndex((task) => withAi || !needsAi(task));
        const fromReader = next === -1 ? undefined : urgent.current.splice(next, 1)[0];
        // Everything but a page or summary waited for here gives way to the page in Kindle.
        if (kindleTranslatingRef.current && (!fromReader || fromReader.kind === "notes")) {
          if (fromReader) urgent.current.unshift(fromReader);
          await idle(BUSY_CHECK_MS);
          continue;
        }
        // Background work gives way to the reader's own questions to the AI.
        if (!fromReader && isChatBusyRef.current()) {
          await idle(BUSY_CHECK_MS);
          continue;
        }
        const task = fromReader ?? (pausedRef.current ? null : nextBackgroundTask(withAi));
        if (!task) {
          countProgress(null);
          await idle(withAi ? undefined : Math.max(0, aiAwayUntil.current - Date.now()));
          continue;
        }

        let ai: Ai | null = null;
        try {
          if (needsAi(task)) ai = await chooseModel();
        } catch (e) {
          // The book was closed while waiting: its jobs must not reach the next book's queue.
          if (signal.aborted) break;
          if (fromReader) urgent.current.unshift(fromReader);
          const message = whyUnavailable(e);
          if (task.kind === "translate" && fromReader) setPage(task.page, { status: "error", message });
          // A summary asked for with a button, also one still behind other work, would otherwise
          // look as if it were being written. (The screen shows one at a time: the last asked for.)
          const summary = urgent.current.filter((t) => t.kind === "summary").pop();
          if (summary) setSummaryWork({ chapter: chapterKey(summary.chapter), status: "error", message });
          if (macTranslates) {
            if (task.kind === "notes") {
              const state = pagesRef.current.get(task.page);
              if (state?.status === "done") setPage(task.page, { ...state, writingNotes: false, notesMessage: message });
            }
            aiAwayUntil.current = Date.now() + OFFLINE_RETRY_MS;
            continue;
          }
          countProgress(null, message);
          await idle(OFFLINE_RETRY_MS);
          continue;
        }

        // The book was closed while the model was looked up: nothing of it may run any more.
        if (signal.aborted) break;
        // Kindle began in the meantime: back to the top, where the task waits its turn.
        if (kindleTranslatingRef.current && (!fromReader || fromReader.kind === "notes")) {
          if (fromReader) urgent.current.unshift(fromReader);
          continue;
        }

        countProgress(describe(task));
        const job = new AbortController();
        const stopJob = () => job.abort();
        signal.addEventListener("abort", stopJob, { once: true });
        // Notes, and anything done only to get ahead, give way to the reader (see `schedule`).
        if (task.kind === "notes" || !fromReader) {
          droppable.current = { task, background: !fromReader, stop: stopJob };
        }
        try {
          if (task.kind === "translate") await translatePage(task.page, task.fresh, ai, job.signal, task.as);
          else if (!ai) throw new Error("looked up above for every other job");
          else if (task.kind === "notes") await writeNotes(task.page, ai, job.signal);
          else await writeSummary(task.chapter, ai, task.fresh ?? false, job.signal);
        } catch (e) {
          if (signal.aborted) break;
          // Dropped for the reader's page, not failed. What the screen showed of the job is
          // taken back, so nothing is left looking as if it were still being worked on.
          if (job.signal.aborted) {
            if (task.kind === "notes") {
              const state = pagesRef.current.get(task.page);
              if (state?.status === "done") setPage(task.page, { ...state, writingNotes: false });
              // The reader has not left this page: its notes only make room for the one in Kindle.
              if (kindleTranslatingRef.current) urgent.current.push(task);
            } else if (task.kind === "translate") {
              // Half a translation would otherwise stay on the page, counted as under way.
              if (pagesRef.current.get(task.page)?.status === "translating") forgetPage(task.page);
            } else {
              setSummaryWork(null);
            }
            continue;
          }
          failed.current.add(taskKey(task));
          if (task.kind === "translate") setPage(task.page, { status: "error", message: readerMessage(e) });
          if (task.kind === "summary") setSummaryWork({ chapter: chapterKey(task.chapter), status: "error", message: readerMessage(e) });
          if (task.kind === "notes") {
            const state = pagesRef.current.get(task.page);
            if (state?.status === "done") setPage(task.page, { ...state, writingNotes: false });
          }
        } finally {
          droppable.current = null;
          signal.removeEventListener("abort", stopJob);
        }
        countProgress(null);
      }
    })();

    return () => controller.abort();
  }, [pdf, documentId, bookLanguage, translateEveryPage, setPage, forgetPage, countProgress]);

  // What is under way and can be done later makes room at once.
  useEffect(() => {
    if (kindleTranslating) droppable.current?.stop();
  }, [kindleTranslating]);

  // The table of contents arrives a moment after the book opens. It only adds chapters to
  // summarize, so the work already under way goes on.
  useEffect(() => {
    chapters.current =
      pdf && outline
        ? listChapters(outline, pdf.numPages).filter((c) => c.lastPage - c.firstPage < MAX_BACKGROUND_CHAPTER_PAGES)
        : [];
    setProgress((prev) => ({ ...prev, chapterCount: chapters.current.length }));
    wake.current?.();
  }, [pdf, outline]);

  // The page on screen and the next one come first while the translation is open. Both are
  // translated before any notes are written: notes take about three times as long, and the reader
  // should find the next page translated when they turn to it.
  useEffect(() => {
    if (!translationOpen || !pdf || documentId === null || bookLanguage === null) return;
    let cancelled = false;
    const pages = [...new Set([currentPage, Math.min(currentPage + 1, pdf.numPages)])];
    (async () => {
      // A translation that is already saved is shown straight away. It needs no AI, so it must
      // not wait in line behind whatever the AI is busy with.
      const states = new Map<number, PageTranslationState | undefined>();
      for (const page of pages) {
        let state = pagesRef.current.get(page);
        if (!state) {
          const saved = await getPageTranslation(documentId, page).catch(() => null);
          if (cancelled) return;
          // A translation of a page that is in Japanese (made before the app could tell, or
          // before the book's language was set right) is not shown: the page goes back in line,
          // where it is marked as not to be translated.
          const outdated =
            saved !== null &&
            !saved.data.languageByReader &&
            !saved.data.alreadyJapanese &&
            (await takenForJapanese(pdf, page, { bookLanguage, translateEveryPage }).catch(() => false));
          if (cancelled) return;
          if (saved && !outdated) {
            state = { status: "done", data: saved.data, model: saved.model, writingNotes: false };
            translated.current.add(page);
            setPage(page, state);
          }
        }
        states.set(page, state);
      }
      schedule([
        ...pages
          .filter((page) => !states.get(page) || states.get(page)?.status === "error")
          .map((page): Task => ({ kind: "translate", page, fresh: false })),
        ...pages
          .filter((page) => {
            const state = states.get(page);
            return !(state?.status === "done" && state.data.notes);
          })
          .map((page): Task => ({ kind: "notes", page })),
      ]);
    })();
    return () => {
      cancelled = true;
    };
  }, [translationOpen, currentPage, pdf, documentId, bookLanguage, translateEveryPage, schedule, setPage]);

  /** Translates a page again. With `as`, the reader corrects the language the app took it for. */
  const retranslate = useCallback(
    (page: number, as?: PageLanguage) => {
      failed.current.delete(`translate:${page}`);
      schedule([
        { kind: "translate", page, fresh: true, as },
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

  /** Writes a chapter's summary now, ahead of the background work, replacing a saved one. */
  const writeChapterSummary = useCallback((chapter: Chapter) => {
    const task: Task = { kind: "summary", chapter, fresh: true };
    failed.current.delete(taskKey(task));
    // Shown as being written from the click on, so the wait behind other work is not taken
    // for a button that does nothing.
    setSummaryWork({ chapter: chapterKey(chapter), status: "writing" });
    // Added to what the reader is already waiting for, not in place of it, and only once.
    if (!urgent.current.some((other) => taskKey(other) === taskKey(task))) urgent.current = [...urgent.current, task];
    // Tried at once, also when it only waits for the AI to come back.
    aiAwayUntil.current = 0;
    wake.current?.();
  }, []);

  return {
    pages,
    retranslate,
    retry,
    progress: { ...progress, paused, translates: bookLanguage !== "japanese" } as WorkerProgress,
    setPaused,
    summaryWork,
    summariesSaved,
    writeChapterSummary,
  };
}

/**
 * Whether the app, on its own, takes a page for Japanese and so leaves it untranslated. What the
 * reader said about the page itself goes before this.
 */
async function takenForJapanese(
  pdf: PDFDocumentProxy,
  page: number,
  { bookLanguage, translateEveryPage }: { bookLanguage: BookLanguage; translateEveryPage: boolean },
): Promise<boolean> {
  if (bookLanguage === "japanese") return true;
  return !translateEveryPage && isJapanese(await getPageText(pdf, page));
}

/** Why no model could be chosen, and what gets the work going again. */
function whyUnavailable(error: unknown): string {
  // Ollama is running here: saying that it is not would send the reader looking in the wrong place.
  if (error instanceof OllamaError && error.kind === "noModel") {
    return "Ollama に AI モデルが入っていません。ターミナルで入れると (例: ollama pull qwen3:8b)、続きから再開します。";
  }
  if (error instanceof OllamaError) return readerMessage(error);
  return "Ollama が動いていません。起動すると続きから再開します。";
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
