import type { PDFDocumentProxy } from "pdfjs-dist";

import { getPageContent } from "./textSearch";

/** A sentence, as characters `start` to `end` of the page text that `getPageText` builds. */
export type SentenceSpan = { start: number; end: number; text: string };
export type ParagraphSpan = { sentences: SentenceSpan[] };

type Line = { start: number; end: number; top: number; height: number; left: number };

/**
 * Splits a page into paragraphs and sentences, for translating sentence by sentence.
 * PDFs store only positioned pieces of text, so paragraphs are found from the layout: a new one
 * starts where the gap between lines grows, the text size changes, the text jumps up (a new
 * column), or an item of a list begins.
 */
export async function segmentPage(pdf: PDFDocumentProxy, pageNumber: number): Promise<ParagraphSpan[]> {
  const { text, pieces } = await getPageContent(pdf, pageNumber);

  // Group the pieces into lines, noting where each line starts and ends in the page text.
  const lines: Line[] = [];
  let line: Line | null = null;
  for (const piece of pieces) {
    const [, , c, d, x, y] = piece.transform;
    const height = Math.hypot(c, d) || piece.height;
    if (piece.end > piece.start) {
      line ??= { start: piece.start, end: piece.end, top: y, height, left: x };
      line.height = Math.max(line.height, height);
    }
    if (line) line.end = piece.end;
    if (piece.endsLine) {
      if (line) lines.push(line);
      line = null;
    }
  }
  if (line) lines.push(line);

  const paragraphs: Line[][] = [];
  for (const current of lines) {
    if (text.slice(current.start, current.end).trim() === "") continue;
    const paragraph = paragraphs[paragraphs.length - 1];
    const previous = paragraph?.[paragraph.length - 1];
    // PDF y grows upward, so the gap is the previous line's y minus this one's.
    const gap = previous ? previous.top - current.top : 0;
    const startsNew =
      !previous ||
      startsListItem(text.slice(current.start, current.end), text.slice(paragraph[0].start, previous.end)) ||
      gap <= 0 ||
      gap > previous.height * 1.6 ||
      Math.abs(current.height - previous.height) > previous.height * 0.15;
    if (startsNew) paragraphs.push([current]);
    else paragraph.push(current);
  }

  return paragraphs.map((paragraphLines) => ({
    sentences: splitSentences(text, paragraphLines[0].start, paragraphLines[paragraphLines.length - 1].end),
  }));
}

const BULLET = /^\s*[•◦▪▫‣●○■□∙]/;
const ITEM_NUMBER = /^\s*\(?\d{1,2}[.)]\s/;

/**
 * Whether a line begins an item of a list. Items often follow each other without a wider gap and
 * without periods, so nothing else tells them apart.
 */
export function startsListItem(line: string, paragraph: string): boolean {
  if (BULLET.test(line)) return true;
  // A number can also just be where a sentence was broken ("... as in version / 2. Then ..."), so
  // it only counts after the end of a sentence, after a colon, or within a numbered list.
  return ITEM_NUMBER.test(line) && (/[.!?:;。！？：]["'”’)\]]?\s*$/.test(paragraph) || ITEM_NUMBER.test(paragraph));
}

// Words that end with a period but do not end a sentence.
const ABBREVIATIONS = /(?:\b(?:e\.g|i\.e|etc|vs|Mr|Mrs|Ms|Dr|Prof|Fig|Eq|No|Vol|al|cf|approx)|\b[A-Z])\.$/;

export function splitSentences(text: string, from = 0, to = text.length): SentenceSpan[] {
  const sentences: SentenceSpan[] = [];
  // A sentence ends at . ! ? (or their Japanese forms), maybe followed by a quote or bracket,
  // then a space, and the next one starts with a capital, digit or opening quote.
  const boundary = /[.!?。！？]["'”’)\]]?(?=\s+["'“‘(\[]?[A-Z0-9])|[。！？]/g;
  const paragraph = text.slice(from, to);
  let sentenceStart = 0;
  for (const match of paragraph.matchAll(boundary)) {
    const end = match.index + match[0].length;
    const sentence = paragraph.slice(sentenceStart, end);
    // "2." alone is the number of a list item, and belongs to the words after it.
    if (ABBREVIATIONS.test(sentence) || /^\s*\(?\d+\.$/.test(sentence)) continue;
    push(sentenceStart, end);
    sentenceStart = end;
  }
  push(sentenceStart, paragraph.length);
  return sentences;

  function push(start: number, end: number) {
    const raw = paragraph.slice(start, end);
    const lead = raw.length - raw.trimStart().length;
    const trimmed = raw.trim();
    if (trimmed === "") return;
    sentences.push({ start: from + start + lead, end: from + start + lead + trimmed.length, text: trimmed });
  }
}
