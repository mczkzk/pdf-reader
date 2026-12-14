import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { PDFDocumentProxy } from "@/lib/pdf/pdfjs";
import { findMatches, getPageText } from "@/lib/pdf/textSearch";

export type SearchMatch = {
  pageNumber: number;
  /** Which match on its page, counting from 0. The page's highlights use the same numbering. */
  indexOnPage: number;
  before: string;
  text: string;
  after: string;
};

export type ActiveMatch = {
  pageNumber: number;
  indexOnPage: number;
  /** Changes on every selection, even of the same match, so the viewer scrolls to it again. */
  key: number;
};

/** The search as the pages need it: what to mark, and which match is selected. */
export type ViewerSearch = { query: string; active: ActiveMatch | null };

const TYPING_DELAY_MS = 200;
const SNIPPET_CHARS = 40;
// A very common query (one letter) could match tens of thousands of times. The list stops here;
// the pages still highlight every match.
const MAX_RESULTS = 1000;

/**
 * `onNavigate` is called with a match right when it is selected, before the highlights update,
 * so the viewer can open its page first and the page can then scroll to the match itself.
 */
export function useSearch(pdf: PDFDocumentProxy | null, onNavigate: (match: SearchMatch) => void) {
  const onNavigateRef = useRef(onNavigate);
  onNavigateRef.current = onNavigate;
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchMatch[]>([]);
  const [searching, setSearching] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [activeKey, setActiveKey] = useState(0);

  useEffect(() => {
    setResults([]);
    setActiveIndex(null);
    const trimmed = query.trim();
    if (pdf === null || trimmed === "") {
      setSearching(false);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      const found: SearchMatch[] = [];
      for (let page = 1; page <= pdf.numPages && found.length < MAX_RESULTS; page++) {
        let text: string;
        try {
          text = await getPageText(pdf, page);
        } catch {
          // A page whose text cannot be read is skipped, not the whole search.
          continue;
        }
        if (cancelled) return;
        findMatches(text, trimmed).forEach((start, indexOnPage) => {
          if (found.length >= MAX_RESULTS) return;
          found.push({
            pageNumber: page,
            indexOnPage,
            before: text.slice(Math.max(0, start - SNIPPET_CHARS), start).trimStart(),
            text: text.slice(start, start + trimmed.length),
            after: text.slice(start + trimmed.length, start + trimmed.length + SNIPPET_CHARS).trimEnd(),
          });
        });
        // Show results as they come in, without re-rendering for every page of a long book.
        if (page % 20 === 0) setResults([...found]);
      }
      if (cancelled) return;
      setResults(found);
      setSearching(false);
    }, TYPING_DELAY_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [pdf, query]);

  const select = useCallback(
    (index: number) => {
      const match = results[index];
      if (!match) return;
      onNavigateRef.current(match);
      setActiveIndex(index);
      setActiveKey((k) => k + 1);
    },
    [results],
  );

  const step = useCallback(
    (direction: 1 | -1) => {
      if (results.length === 0) return;
      const from = activeIndex ?? (direction === 1 ? -1 : 0);
      select((from + direction + results.length) % results.length);
    },
    [results.length, activeIndex, select],
  );

  const activeResult = activeIndex === null ? null : (results[activeIndex] ?? null);
  const active = useMemo<ActiveMatch | null>(
    () =>
      activeResult && { pageNumber: activeResult.pageNumber, indexOnPage: activeResult.indexOnPage, key: activeKey },
    [activeResult, activeKey],
  );
  /** What the pages mark. Changes only with the query or the selected match. */
  const onPages = useMemo<ViewerSearch>(() => ({ query, active }), [query, active]);

  return {
    query,
    setQuery,
    results,
    searching,
    isCapped: results.length >= MAX_RESULTS,
    activeIndex,
    onPages,
    select,
    next: () => step(1),
    previous: () => step(-1),
  };
}

export type SearchState = ReturnType<typeof useSearch>;
