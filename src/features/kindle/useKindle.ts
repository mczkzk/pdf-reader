import { useCallback, useEffect, useRef, useState } from "react";

import { chooseModel } from "@/lib/ai/ollama";
import { translateParagraph } from "@/lib/ai/translate";
import { pickKindleWindow, readKindlePage, stopKindle, tellKindleTranslating, watchKindleEnd } from "@/lib/api/kindle";
import type { TranslatedParagraph } from "@/lib/api/translations";
import { readerMessage } from "@/lib/errors";
import { splitSentences } from "@/lib/pdf/pageSegments";

import { paragraphsOf } from "./paragraphs";

export type Watching = { status: "off" } | { status: "choosing" } | { status: "on"; title: string };

export type KindlePage =
  | { status: "reading" }
  | { status: "translating"; paragraphs: TranslatedParagraph[]; done: number }
  | { status: "done"; paragraphs: TranslatedParagraph[] };

/**
 * The Kindle window being watched, and the translation of the page last read from it. Kept only
 * here, never saved: the library's database is backed up into a folder of the reader's choice,
 * and the words of a Kindle book have no place there.
 */
export function useKindle() {
  const [watching, setWatching] = useState<Watching>({ status: "off" });
  const [page, setPage] = useState<KindlePage | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const job = useRef<AbortController | null>(null);

  useEffect(
    () =>
      watchKindleEnd(() => {
        setWatching({ status: "off" });
        setMessage("Kindle のウィンドウが閉じられたか、共有が止められたため、読み取りを終えました。");
      }),
    [],
  );
  useEffect(() => () => job.current?.abort(), []);

  // From the press of the button on, so the AI is free by the time the words have been read.
  const busy = page?.status === "reading" || page?.status === "translating";
  useEffect(() => tellKindleTranslating(busy), [busy]);

  const choose = useCallback(async () => {
    setMessage(null);
    setWatching({ status: "choosing" });
    try {
      const title = await pickKindleWindow();
      setWatching(title === null ? { status: "off" } : { status: "on", title });
    } catch (e) {
      setWatching({ status: "off" });
      setMessage(readerMessage(e));
    }
  }, []);

  /** Ends the watching. A page already read is still translated to its end. */
  const stop = useCallback(async () => {
    try {
      await stopKindle();
      setWatching({ status: "off" });
    } catch (e) {
      setMessage(readerMessage(e));
    }
  }, []);

  /** Reads the page Kindle shows now and translates it, in place of the one before. */
  const translate = useCallback(async () => {
    job.current?.abort();
    const { signal } = (job.current = new AbortController());
    setMessage(null);
    setPage({ status: "reading" });
    try {
      const texts = paragraphsOf(await readKindlePage());
      if (signal.aborted) return;
      const paragraphs: TranslatedParagraph[] = texts.map((text) => ({
        sentences: splitSentences(text).map((s) => ({ start: s.start, end: s.end, source: s.text, translation: "" })),
      }));
      if (paragraphs.length > 0) {
        setPage({ status: "translating", paragraphs: [...paragraphs], done: 0 });
        const ai = await chooseModel();
        for (let i = 0; i < paragraphs.length; i++) {
          const { sentences } = paragraphs[i];
          const translations = await translateParagraph({ ...ai, sentences: sentences.map((s) => s.source), signal });
          if (signal.aborted) return;
          paragraphs[i] = { sentences: sentences.map((s, j) => ({ ...s, translation: translations[j] ?? "" })) };
          setPage({ status: "translating", paragraphs: [...paragraphs], done: i + 1 });
        }
      }
      setPage({ status: "done", paragraphs });
    } catch (e) {
      if (signal.aborted) return;
      // What was translated before it failed stays readable.
      setPage((shown) => (shown?.status === "translating" && shown.done > 0 ? { status: "done", paragraphs: shown.paragraphs } : null));
      setMessage(readerMessage(e));
    }
  }, []);

  return { watching, page, message, choose, stop, translate };
}
