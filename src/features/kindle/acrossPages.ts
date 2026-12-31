import { splitSentences } from "@/lib/pdf/pageSegments";

import { ENDS_SENTENCE, join, type Position } from "./paragraphs";

/** A page as it was read from the picture. */
export type ReadPage = { texts: string[]; position: Position | null };

/** A page's paragraphs with the sentences at its edges made whole, and which edges that was. */
export type WholePage = { texts: string[]; fromPrevious: boolean; intoNext: boolean };

/** What tells a paragraph from others. Spaces and marks are read a little differently each time. */
export const keyOf = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

// How far the next page can be. The two pages of an open book are turned together, and a page of
// Kindle's covers some ten to forty of its "locations".
const FARTHEST = { page: 2, location: 100 };
// Fewer words without a full stop are a label in a figure or a heading.
const FEWEST_WORDS = 4;

/** The beginning of a sentence that the page ends in the middle of. */
function cutOffAt(texts: string[]): string | null {
  const last = texts[texts.length - 1];
  if (last === undefined || ENDS_SENTENCE.test(last)) return null;
  const sentence = splitSentences(last).pop()?.text;
  return sentence && sentence.split(/\s+/).length >= FEWEST_WORDS ? sentence : null;
}

/** The rest of a sentence that the page begins in the middle of. */
function goesOnWith(texts: string[]): string | null {
  const first = texts[0];
  // With a capital it may as well be a heading or a new sentence.
  return first !== undefined && /^\p{Ll}/u.test(first) ? (splitSentences(first)[0]?.text ?? null) : null;
}

/**
 * Remembers which pages follow each other, from how the reader turned them, so that a sentence
 * running over from one to the next can be translated as a whole on both. Only the pages seen
 * since the window was opened are known: the English is not saved.
 */
export class PageEdges {
  // By the last paragraph of a page, and by the first one of the page after it.
  private after = new Map<string, { rest: string; page: string }>();
  private before = new Map<string, string>();

  /** The reader went from one page to the other, without a page in between. */
  turned(from: ReadPage, to: ReadPage): void {
    const distance =
      from.position && to.position?.unit === from.position.unit ? to.position.number - from.position.number : 0;
    if (from.position && Math.abs(distance) > FARTHEST[from.position.unit]) return;
    // Where Kindle does not say, the reader is taken to read on, unless the page is known to come
    // before this one.
    if (distance === 0 && this.after.get(lastKey(to))?.page === firstKey(from)) return;
    const [first, second] = distance < 0 ? [to, from] : [from, to];
    const beginning = cutOffAt(first.texts);
    const rest = goesOnWith(second.texts);
    if (beginning === null || rest === null) return;
    this.after.set(lastKey(first), { rest, page: firstKey(second) });
    this.before.set(firstKey(second), beginning);
  }

  whole(page: ReadPage): WholePage {
    const texts = [...page.texts];
    const beginning = this.before.get(firstKey(page));
    const rest = this.after.get(lastKey(page))?.rest;
    if (rest !== undefined) texts.push(join(texts.pop() ?? "", rest));
    if (beginning !== undefined) texts.unshift(join(beginning, texts.shift() ?? ""));
    return { texts, fromPrevious: beginning !== undefined, intoNext: rest !== undefined };
  }
}

const firstKey = ({ texts }: ReadPage) => keyOf(texts[0] ?? "");
const lastKey = ({ texts }: ReadPage) => keyOf(texts[texts.length - 1] ?? "");
