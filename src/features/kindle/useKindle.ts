import { useCallback, useEffect, useRef, useState } from "react";

import { translateFast } from "@/lib/ai/fastTranslate";
import { chooseModel } from "@/lib/ai/ollama";
import { explainExpressions, type ModelNote } from "@/lib/ai/translate";
import {
  keepKindleNotes,
  keepKindleTranslation,
  pickKindleWindow,
  readKindlePage,
  recallKindleNotes,
  recallKindleTranslations,
  stopKindle,
  tellKindleTranslating,
  watchKindleEnd,
  watchKindleTurns,
} from "@/lib/api/kindle";
import type { TranslatedParagraph } from "@/lib/api/translations";
import { readerMessage } from "@/lib/errors";
import { splitSentences } from "@/lib/pdf/pageSegments";

import { keyOf, PageEdges, type ReadPage, type WholePage } from "./acrossPages";
import { paragraphsOf, positionOf } from "./paragraphs";

export type Watching = { status: "off" } | { status: "choosing" } | { status: "on"; title: string };

export type KindlePage =
  | { status: "reading" }
  | ({ status: "translating"; paragraphs: TranslatedParagraph[]; done: number } & Edges)
  | ({ status: "done"; paragraphs: TranslatedParagraph[] } & Edges);
/** Whether the first sentence begins on the page before, and the last one ends on the next. */
type Edges = Omit<WholePage, "texts">;

// For one paragraph; a whole page gets up to 8.
const MAX_NOTES = 3;
// Headings and labels have nothing to explain, and each would take the AI several seconds.
const FEWEST_WORDS = 6;

/** A paragraph cut into sentences, with what is known of their translations. */
function withTranslations(text: string, translations: string[]): TranslatedParagraph {
  const sentences = splitSentences(text);
  // Read a little differently this time, it can fall into other sentences than when it was
  // translated. The whole translation then goes with the first one.
  const paired = translations.length === sentences.length;
  return {
    sentences: sentences.map((s, i) => ({
      start: s.start,
      end: s.end,
      source: s.text,
      translation: paired ? translations[i] : i === 0 ? translations.join("") : "",
    })),
  };
}

/** Whether nearly all of what was read is on the page already shown: only a menu came or went. */
function isSamePage(texts: string[], shown: string[]): boolean {
  const known = new Set(shown.map(keyOf));
  const length = (list: string[]) => list.reduce((sum, text) => sum + text.length, 0);
  const kept = length(texts.filter((text) => known.has(keyOf(text))));
  return kept >= 0.8 * Math.max(length(texts), length(shown));
}

/**
 * The Kindle window being watched, and the translation of the page it shows, page after page.
 * Translations are saved by paragraph and not by page (Kindle's pages change with the size of the
 * window and the letters), so a page seen before is shown at once, and one left halfway goes on
 * where it was.
 */
export function useKindle() {
  const [watching, setWatching] = useState<Watching>({ status: "off" });
  const [page, setPage] = useState<KindlePage | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  /** Goes up with every page put on screen. */
  const [turn, setTurn] = useState(0);
  const [notes, setNotes] = useState<ReadonlyMap<string, ModelNote[]>>(new Map());
  const knownNotes = useRef(notes);
  /** The paragraph whose notes are being written. */
  const [explaining, setExplaining] = useState<string | null>(null);
  const [notesMessage, setNotesMessage] = useState<string | null>(null);
  const job = useRef<AbortController | null>(null);
  const lastLook = useRef(0);
  /** The paragraphs on screen. `null`: none, or it failed. */
  const shownTexts = useRef<string[] | null>(null);
  /** The page they are of, without what was added from the pages around it. */
  const lastRead = useRef<ReadPage | null>(null);
  const edges = useRef(new PageEdges());
  /** A page may have gone by unread, so the next one read need not follow the last. */
  const missedOne = useRef(false);

  useEffect(
    () =>
      watchKindleEnd(() => {
        lastLook.current++;
        setPage((shown) => (shown?.status === "reading" ? null : shown));
        setWatching({ status: "off" });
        setMessage("Kindle のウィンドウが閉じられたか、共有が止められたため、読み取りを終えました。");
      }),
    [],
  );
  useEffect(() => () => job.current?.abort(), []);

  const busy = page?.status === "reading" || page?.status === "translating" || explaining !== null;
  useEffect(() => tellKindleTranslating(busy), [busy]);

  /**
   * Notes on the expressions that are hard for a learner, one paragraph after the other from the
   * top. Each takes the AI over ten seconds, so they come in while the page is being read, and
   * turning the page gives up the rest.
   */
  const explain = useCallback(async (texts: string[], signal: AbortSignal) => {
    const waiting = texts.filter((text) => text.split(/\s+/).length >= FEWEST_WORDS);
    setNotesMessage(null);
    const add = (found: [string, ModelNote[]][]) => {
      knownNotes.current = new Map([...knownNotes.current, ...found]);
      setNotes(knownNotes.current);
    };
    try {
      // Not being able to look them up only means writing them again.
      const saved = await recallKindleNotes(waiting).catch(() => []);
      if (signal.aborted) return;
      add(saved.flatMap((list, i) => (list ? [[keyOf(waiting[i]), list]] : [])));
      for (const text of waiting) {
        const key = keyOf(text);
        if (knownNotes.current.has(key)) continue;
        setExplaining(key);
        const ai = await chooseModel();
        const found = await explainExpressions({ ...ai, text, max: MAX_NOTES, signal });
        if (signal.aborted) return;
        // The AI was told to copy the expression from the text, so one that is not there was made up.
        const real = found.filter((note) => text.toLowerCase().includes(note.expression.trim().toLowerCase()));
        add([[key, real]]);
        keepKindleNotes(text, ai.model, real).catch((e) => console.error("Could not save notes", e));
      }
    } catch (e) {
      if (!signal.aborted) setNotesMessage(readerMessage(e));
    } finally {
      // Given up, it is the next page that says what is being written.
      if (!signal.aborted) setExplaining(null);
    }
  }, []);

  const translate = useCallback(async ({ texts, ...around }: WholePage, fresh: boolean) => {
    job.current?.abort();
    const { signal } = (job.current = new AbortController());
    shownTexts.current = texts;
    setExplaining(null);
    setNotesMessage(null);
    // Not being able to look them up only means translating again.
    const saved = fresh ? [] : await recallKindleTranslations(texts).catch(() => []);
    if (signal.aborted) return;
    const paragraphs = texts.map((text, i) => withTranslations(text, saved[i] ?? []));
    const waiting = texts.flatMap((_, i) => (saved[i] ? [] : [i]));
    setMessage(null);
    setTurn((n) => n + 1);
    try {
      let done = texts.length - waiting.length;
      if (waiting.length > 0) {
        setPage({ status: "translating", paragraphs: [...paragraphs], done, ...around });
        for (const i of waiting) {
          const sentences = paragraphs[i].sentences.map((s) => s.source);
          const { translations, model } = await translateFast(sentences, signal);
          if (signal.aborted) return;
          paragraphs[i] = withTranslations(texts[i], translations);
          keepKindleTranslation(texts[i], model, translations).catch((e) => console.error("Could not save a translation", e));
          done++;
          setPage({ status: "translating", paragraphs: [...paragraphs], done, ...around });
        }
      }
      if (signal.aborted) return;
      setPage({ status: "done", paragraphs, ...around });
      void explain(texts, signal);
    } catch (e) {
      if (signal.aborted) return;
      // What was translated before it failed stays readable, and the rest can be tried again.
      shownTexts.current = null;
      setPage({ status: "done", paragraphs, ...around });
      setMessage(readerMessage(e));
    }
  }, [explain]);

  /** Reads what Kindle shows now, and translates it if it is another page than the one shown. */
  const look = useCallback(async (fresh = false) => {
    const mine = ++lastLook.current;
    setPage((shown) => shown ?? { status: "reading" });
    try {
      const picture = await readKindlePage();
      // Turned again in the meantime: the later look is the one that counts.
      if (mine !== lastLook.current) {
        missedOne.current = true;
        return;
      }
      const read: ReadPage = { texts: paragraphsOf(picture), position: positionOf(picture) };
      const before = lastRead.current;
      const same = before !== null && isSamePage(read.texts, before.texts);
      if (before && !same && !missedOne.current) edges.current.turned(before, read);
      missedOne.current = false;
      if (same && !fresh && shownTexts.current !== null) {
        setMessage(null);
        return;
      }
      lastRead.current = read;
      await translate(edges.current.whole(read), fresh);
    } catch (e) {
      missedOne.current = true;
      if (mine !== lastLook.current) return;
      setPage((shown) => (shown?.status === "reading" ? null : shown));
      setMessage(readerMessage(e));
    }
  }, [translate]);

  useEffect(() => watchKindleTurns(() => void look()), [look]);

  const choose = useCallback(async () => {
    setMessage(null);
    setWatching({ status: "choosing" });
    missedOne.current = true;
    try {
      const title = await pickKindleWindow();
      setWatching(title === null ? { status: "off" } : { status: "on", title });
      if (title !== null) void look();
    } catch (e) {
      setWatching({ status: "off" });
      setMessage(readerMessage(e));
    }
  }, [look]);

  /** Ends the watching. A page already read is still translated to its end. */
  const stop = useCallback(async () => {
    try {
      await stopKindle();
      // A look under way has nothing to look at any more.
      lastLook.current++;
      setPage((shown) => (shown?.status === "reading" ? null : shown));
      setWatching({ status: "off" });
    } catch (e) {
      setMessage(readerMessage(e));
    }
  }, []);

  /** Translates the page again, also what was translated before. After a failure, only the rest. */
  const again = useCallback(async () => {
    await look(shownTexts.current !== null);
  }, [look]);

  const notesOf = useCallback(
    (text: string) => notes.get(keyOf(text)) ?? (explaining === keyOf(text) ? "writing" : null),
    [notes, explaining],
  );
  const retryNotes = useCallback(() => {
    if (shownTexts.current && job.current) void explain(shownTexts.current, job.current.signal);
  }, [explain]);

  return { notesOf, notesMessage, retryNotes, watching, page, message, choose, stop, again, turn };
}
