import { useCallback, useEffect, useRef, useState } from "react";

import type { HoveredSentence } from "@/features/translation/hover";
import { isJapanese } from "@/lib/pdf/language";
import { segmentPage, type SentenceSpan } from "@/lib/pdf/pageSegments";
import type { PDFDocumentProxy } from "@/lib/pdf/pdfjs";
import { caretAt, mapTextLayer, offsetOf, rangeBetween } from "@/lib/pdf/textLayerMap";

const RATE_KEY = "read-aloud-rate";
const VOLUME_KEY = "read-aloud-volume";
/** How fast to read, as a share of the voice's usual speed. Slower ones are for following along. */
export const RATES = [0.7, 0.85, 1, 1.2, 1.5];

export type ReadAloud = {
  status: "idle" | "speaking" | "paused";
  /** The sentence being read, to mark on the page and in the translation. */
  spoken: HoveredSentence | null;
  rate: number;
  /** How loud, from 0.1 to 1 (as loud as the Mac's own volume allows). */
  volume: number;
  error: string | null;
  /**
   * Reads from the first sentence in sight on the page on screen, or the selected words if
   * there are any.
   */
  start: () => void;
  pause: () => void;
  resume: () => void;
  stop: () => void;
  /** Goes on from the sentence at a place in a page's text (while reading or paused). */
  jumpTo: (pageNumber: number, offset: number) => void;
  /** To the sentence after (+1) or before (-1) the one being read. */
  skip: (by: 1 | -1) => void;
  setRate: (rate: number) => void;
  setVolume: (volume: number) => void;
};

type Options = {
  pdf: PDFDocumentProxy | null;
  currentPage: number;
  /** Turns the page, so the reader sees what is being read. */
  goToPage: (pageNumber: number) => void;
};

/**
 * Reads the book aloud with the voices that come with macOS, sentence by sentence, so the one
 * being read can be marked on the page. Nothing leaves the Mac. At the end of a page it goes on
 * with the next one.
 */
export function useReadAloud({ pdf, currentPage, goToPage }: Options): ReadAloud {
  const [status, setStatus] = useState<ReadAloud["status"]>("idle");
  const [spoken, setSpoken] = useState<HoveredSentence | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rate, setRateState] = useState(() => {
    const saved = Number(localStorage.getItem(RATE_KEY));
    return RATES.includes(saved) ? saved : 1;
  });
  const rateRef = useRef(rate);
  rateRef.current = rate;
  const [volume, setVolumeState] = useState(() => {
    const saved = Number(localStorage.getItem(VOLUME_KEY));
    return saved >= 0.1 && saved <= 1 ? saved : 1;
  });
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const pageRef = useRef(currentPage);
  pageRef.current = currentPage;
  // Where the reading is: the sentences of one page and which of them is next. `selection`
  // is set while only selected words are read, which end where they end.
  const place = useRef<{ page: number; sentences: SentenceSpan[]; index: number; selection: boolean } | null>(null);
  // Goes up whenever the reading is stopped or moved, so a sentence that ends (or is cut off)
  // after that does not carry on from where it was.
  const run = useRef(0);
  // Goes up with every click on a sentence, so of two quick ones only the last counts.
  const jump = useRef(0);
  const jumpKey = useRef(0);

  const speakFrom = useCallback(
    (index: number) => {
      const at = place.current;
      if (!at || !pdf) return;
      const mine = ++run.current;
      window.speechSynthesis.cancel();
      const live = () => run.current === mine;

      const nextPage = async () => {
        // Pages without words (pictures, blank pages) are passed over.
        for (let page = at.page + 1; page <= pdf.numPages; page++) {
          const sentences = (await segmentPage(pdf, page)).flatMap((p) => p.sentences);
          if (!live()) return;
          if (sentences.length > 0) {
            place.current = { page, sentences, index: 0, selection: false };
            goToPage(page);
            speakFrom(0);
            return;
          }
        }
        finish();
      };
      const finish = () => {
        place.current = null;
        setSpoken(null);
        setStatus("idle");
      };

      if (index >= at.sentences.length) {
        if (at.selection) finish();
        else void nextPage();
        return;
      }
      at.index = Math.max(index, 0);
      const sentence = at.sentences[at.index];
      const text = sentence.text.replace(/\s+/g, " ").trim();
      const utterance = new SpeechSynthesisUtterance(text);
      // The voice follows the sentence, not the book: books mix languages.
      utterance.lang = isJapanese(text) ? "ja-JP" : "en-US";
      utterance.rate = rateRef.current;
      utterance.volume = volumeRef.current;
      utterance.onend = () => live() && speakFrom(at.index + 1);
      utterance.onerror = (e) => {
        // Being cut off by a stop or a skip is not a failure.
        if (!live() || e.error === "canceled" || e.error === "interrupted") return;
        finish();
        setError("読み上げできませんでした。macOS の読み上げの声が使えるか確かめてください。");
      };
      // Kept, because the browser forgets an utterance nobody holds, and then never says it ended.
      held.current = utterance;
      if (!at.selection) {
        // The page follows the reading, but only when the sentence is out of sight.
        setSpoken({ pageNumber: at.page, start: sentence.start, end: sentence.end, from: "page", jumpKey: ++jumpKey.current });
      }
      setStatus("speaking");
      window.speechSynthesis.speak(utterance);
    },
    [pdf, goToPage],
  );
  const held = useRef<SpeechSynthesisUtterance | null>(null);

  const stop = useCallback(() => {
    run.current++;
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    place.current = null;
    setSpoken(null);
    setStatus("idle");
  }, []);

  const start = useCallback(() => {
    setError(null);
    if (!pdf) return;
    if (!("speechSynthesis" in window)) {
      setError("この環境では読み上げが使えません。");
      return;
    }
    const selected = window.getSelection()?.toString().trim() ?? "";
    if (selected !== "") {
      place.current = { page: pageRef.current, sentences: [{ start: 0, end: 0, text: selected }], index: 0, selection: true };
      speakFrom(0);
      return;
    }
    const page = pageRef.current;
    const mine = ++run.current;
    void segmentPage(pdf, page).then(
      (paragraphs) => {
        if (run.current !== mine) return;
        // On a page with nothing to read, this moves on to the next page that has words.
        const sentences = paragraphs.flatMap((p) => p.sentences);
        place.current = { page, sentences, index: 0, selection: false };
        speakFrom(firstInSight(page, sentences));
      },
      () => setError("このページの文字を読み取れませんでした。"),
    );
  }, [pdf, speakFrom]);

  const jumpTo = useCallback(
    (page: number, offset: number) => {
      if (!pdf || !place.current) return;
      const mine = ++jump.current;
      // The voice goes on until the sentence is found: a click between sentences, or on a page
      // that cannot be read, must not silence it.
      void segmentPage(pdf, page).then(
        (paragraphs) => {
          // Stopped in the meantime: the click no longer means anything.
          if (jump.current !== mine || !place.current) return;
          const sentences = paragraphs.flatMap((p) => p.sentences);
          let index = sentences.findIndex((s) => offset >= s.start && offset < s.end);
          // The right half of a sentence's last character counts as the spot just after it.
          if (index === -1) index = sentences.findIndex((s) => offset === s.end);
          if (index === -1) return;
          place.current = { page, sentences, index, selection: false };
          speakFrom(index);
        },
        (e: unknown) => console.error("Could not read the page that was clicked", e),
      );
    },
    [pdf, speakFrom],
  );

  // While reading (or paused), a click on a sentence of the page goes on from there. A drag
  // that selects words is not such a click.
  const active = status !== "idle";
  useEffect(() => {
    if (!active) return;
    const onClick = (e: MouseEvent) => {
      const layer = (e.target as Element | null)?.closest?.<HTMLElement>("main .textLayer");
      const page = Number(layer?.closest<HTMLElement>("[data-page]")?.dataset.page);
      if (!layer || !page || !window.getSelection()?.isCollapsed) return;
      const caret = caretAt(e.clientX, e.clientY);
      const offset = caret && offsetOf(mapTextLayer(layer), caret.node, caret.offset);
      if (offset !== null && offset !== undefined) jumpTo(page, offset);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [active, jumpTo]);

  // Stopping in the middle of a sentence and going on from its start, not from the word: the
  // browser's own pause is not dependable, and a sentence heard whole is easier to follow.
  const pause = useCallback(() => {
    run.current++;
    window.speechSynthesis.cancel();
    setStatus("paused");
  }, []);
  const resume = useCallback(() => place.current && speakFrom(place.current.index), [speakFrom]);
  const skip = useCallback(
    (by: 1 | -1) => {
      const at = place.current;
      if (!at || at.selection) return;
      // Before the first sentence there is nothing: it is read again from its start.
      speakFrom(Math.max(at.index + by, 0));
    },
    [speakFrom],
  );

  const setRate = useCallback(
    (next: number) => {
      localStorage.setItem(RATE_KEY, String(next));
      setRateState(next);
      rateRef.current = next;
      // Heard at once, not from the next sentence on.
      if (place.current && run.current > 0 && window.speechSynthesis.speaking) speakFrom(place.current.index);
    },
    [speakFrom],
  );

  // A sentence that is being said keeps the loudness it started with, so it is started again,
  // but only once the slider has been still for a moment: not at every step of a drag.
  const volumeSettled = useRef(0);
  const setVolume = useCallback(
    (next: number) => {
      localStorage.setItem(VOLUME_KEY, String(next));
      setVolumeState(next);
      volumeRef.current = next;
      window.clearTimeout(volumeSettled.current);
      volumeSettled.current = window.setTimeout(() => {
        if (place.current && window.speechSynthesis.speaking) speakFrom(place.current.index);
      }, 250);
    },
    [speakFrom],
  );

  // Another book, or the app going away: the voice must not go on by itself.
  useEffect(() => stop, [pdf, stop]);

  return { status, spoken, rate, volume, error, start, pause, resume, stop, skip, jumpTo, setRate, setVolume };
}

/**
 * Which sentence of a page is the first one in sight: the top of the page may be scrolled
 * away, and the reader wants to hear what they are looking at. The first one if the page's
 * text is not on screen.
 */
function firstInSight(page: number, sentences: SentenceSpan[]): number {
  const layer = document.querySelector<HTMLElement>(`main [data-page="${page}"] .textLayer`);
  const area = layer?.closest<HTMLElement>(".overflow-auto");
  if (!layer || !area) return 0;
  const top = area.getBoundingClientRect().top;
  const map = mapTextLayer(layer);
  const index = sentences.findIndex((s) => {
    const box = rangeBetween(map, s.start, s.end)?.getBoundingClientRect();
    // A sentence counts once its first line is in sight, not when only its end still is.
    return box !== undefined && box.height > 0 && box.top >= top - 4;
  });
  return Math.max(index, 0);
}
