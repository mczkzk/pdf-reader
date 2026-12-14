/**
 * The sentence the reader is pointing at, in the PDF or in the translation, so both sides can
 * mark it. `start` and `end` are positions in the page text.
 */
export type HoveredSentence = {
  pageNumber: number;
  start: number;
  end: number;
  /** Where the pointer is, so only the other side scrolls to show the sentence. */
  from: "page" | "translation";
  /** Set when the reader clicked a translation: the page scrolls to the sentence once per click. */
  jumpKey?: number;
};

// One highlight for the whole app: only one sentence can be under the pointer.
export function setSourceHighlight(range: Range | null): void {
  if (typeof CSS === "undefined" || !("highlights" in CSS)) return;
  if (range) CSS.highlights.set("translation-hover", new Highlight(range));
  else CSS.highlights.delete("translation-hover");
}
