import { useCallback, useEffect, useRef, useState } from "react";

import { chooseModel } from "@/lib/ai/ollama";
import { translateParagraph } from "@/lib/ai/translate";
import { pickKindleWindow, readKindlePage, stopKindle, tellKindleTranslating, watchKindleEnd, watchKindleTurns } from "@/lib/api/kindle";
import type { TranslatedParagraph } from "@/lib/api/translations";
import { readerMessage } from "@/lib/errors";
import { splitSentences } from "@/lib/pdf/pageSegments";

import { paragraphsOf } from "./paragraphs";

export type Watching = { status: "off" } | { status: "choosing" } | { status: "on"; title: string };

export type KindlePage =
  | { status: "reading" }
  | { status: "translating"; paragraphs: TranslatedParagraph[]; done: number }
  | { status: "done"; paragraphs: TranslatedParagraph[] };

/** What tells a paragraph from others. Spaces and marks are read a little differently each time. */
const keyOf = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** Whether nearly all of what was read is on the page already shown: only a menu came or went. */
function isSamePage(texts: string[], shown: string[] | null): boolean {
  if (shown === null) return false;
  const known = new Set(shown.map(keyOf));
  const length = (list: string[]) => list.reduce((sum, text) => sum + text.length, 0);
  const kept = length(texts.filter((text) => known.has(keyOf(text))));
  return kept >= 0.8 * Math.max(length(texts), length(shown));
}

/**
 * The Kindle window being watched, and the translation of the page it shows, page after page.
 * Kept only as long as this window is open, never saved: the library's database is backed up into a folder of the reader's choice,
 * and the words of a Kindle book have no place there.
 */
export function useKindle() {
  const [watching, setWatching] = useState<Watching>({ status: "off" });
  const [page, setPage] = useState<KindlePage | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  /** Goes up with every page put on screen. */
  const [turn, setTurn] = useState(0);
  const job = useRef<AbortController | null>(null);
  const lastLook = useRef(0);
  /** The paragraphs of the page on screen, as they were read. `null`: none, or it failed. */
  const shownTexts = useRef<string[] | null>(null);
  // By paragraph and not by page, so turning back shows a page at once even where a word or a
  // menu was read differently, and a page left halfway goes on where it was.
  const translated = useRef(new Map<string, TranslatedParagraph>());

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

  const busy = page?.status === "reading" || page?.status === "translating";
  useEffect(() => tellKindleTranslating(busy), [busy]);

  const translate = useCallback(async (texts: string[]) => {
    job.current?.abort();
    const { signal } = (job.current = new AbortController());
    shownTexts.current = texts;
    setMessage(null);
    setTurn((n) => n + 1);
    const paragraphs = texts.map(
      (text): TranslatedParagraph =>
        translated.current.get(keyOf(text)) ?? {
          sentences: splitSentences(text).map((s) => ({ start: s.start, end: s.end, source: s.text, translation: "" })),
        },
    );
    const waiting = texts.flatMap((text, i) => (translated.current.has(keyOf(text)) ? [] : [i]));
    try {
      let done = texts.length - waiting.length;
      if (waiting.length > 0) {
        setPage({ status: "translating", paragraphs: [...paragraphs], done });
        const ai = await chooseModel();
        for (const i of waiting) {
          const { sentences } = paragraphs[i];
          const translations = await translateParagraph({ ...ai, sentences: sentences.map((s) => s.source), signal });
          if (signal.aborted) return;
          paragraphs[i] = { sentences: sentences.map((s, j) => ({ ...s, translation: translations[j] ?? "" })) };
          translated.current.set(keyOf(texts[i]), paragraphs[i]);
          done++;
          setPage({ status: "translating", paragraphs: [...paragraphs], done });
        }
      }
      if (!signal.aborted) setPage({ status: "done", paragraphs });
    } catch (e) {
      if (signal.aborted) return;
      // What was translated before it failed stays readable, and the rest can be tried again.
      shownTexts.current = null;
      setPage({ status: "done", paragraphs });
      setMessage(readerMessage(e));
    }
  }, []);

  /** Reads what Kindle shows now, and translates it if it is another page than the one shown. */
  const look = useCallback(async () => {
    const mine = ++lastLook.current;
    setPage((shown) => shown ?? { status: "reading" });
    try {
      const texts = paragraphsOf(await readKindlePage());
      // Turned again in the meantime: the later look is the one that counts.
      if (mine !== lastLook.current) return;
      if (isSamePage(texts, shownTexts.current)) setMessage(null);
      else await translate(texts);
    } catch (e) {
      if (mine !== lastLook.current) return;
      setPage((shown) => (shown?.status === "reading" ? null : shown));
      setMessage(readerMessage(e));
    }
  }, [translate]);

  useEffect(() => watchKindleTurns(() => void look()), [look]);

  const choose = useCallback(async () => {
    setMessage(null);
    setWatching({ status: "choosing" });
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
    shownTexts.current?.forEach((text) => translated.current.delete(keyOf(text)));
    shownTexts.current = null;
    await look();
  }, [look]);

  return { watching, page, message, choose, stop, again, turn };
}
