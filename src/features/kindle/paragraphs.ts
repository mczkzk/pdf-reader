import type { RecognizedLine, RecognizedPage } from "@/lib/api/kindle";
import { startsListItem } from "@/lib/pdf/pageSegments";

type Line = RecognizedLine & { right: number; middle: number };

// Kindle's own words around the page: "Page 12 of 300", "Location 1234", "35%", "5 mins left in chapter".
const KINDLE_FURNITURE = /^(?:(?:page|loc(?:ation)?\.?)\s+[\d,]+(?:\s+of\s+[\d,]+)?|\d{1,3}\s?%|.{0,24}\bleft in (?:chapter|book))(?:\s*[•·|-]?\s*\d{1,3}\s?%)?$/i;
const ENDS_SENTENCE = /[.!?:。！？]["'”’)\]]?$/;

/**
 * Puts the lines read from a picture of a page back together into paragraphs.
 * Kept apart from `segmentPage`, which does this for PDFs: a PDF gives exact text sizes, but the
 * heights read from a picture vary by half between lines of the same size (measured), and books in
 * Kindle mark a paragraph by indenting its first line, often with no wider gap.
 */
export function paragraphsOf(page: RecognizedPage): string[] {
  const pieces = page.lines
    .filter((l) => l.text.trim() !== "" && !KINDLE_FURNITURE.test(l.text.trim()))
    .map((l): Line => ({ ...l, text: l.text.trim(), right: l.left + l.width, middle: l.top + l.height / 2 }));
  if (pieces.length === 0) return [];
  const height = median(pieces.map((l) => l.height));

  const paragraphs: string[] = [];
  let unfinished = false;
  for (const column of columnsOf(pieces, page.width)) {
    const lines = joinRows(column, height);
    const { groups, startsIndented } = splitColumn(lines, height);
    groups.forEach((group, i) => {
      const text = group.reduce((all, line) => join(all, line.text), "");
      // A paragraph cut off at the foot of a column goes on at the top of the next one.
      if (i === 0 && unfinished && !startsIndented) paragraphs.push(join(paragraphs.pop() ?? "", text));
      else paragraphs.push(text);
    });
    unfinished = !ENDS_SENTENCE.test(paragraphs[paragraphs.length - 1]);
  }
  return paragraphs;
}

/** The left column, then the right one, when the page has two; otherwise all of it as one. */
function columnsOf(lines: Line[], pageWidth: number): Line[][] {
  let best: { x: number; crossing: Line[] } | null = null;
  // The gap between two columns is somewhere around the middle of the page.
  for (let share = 0.4; share <= 0.6; share += 0.01) {
    const x = pageWidth * share;
    const crossing = lines.filter((l) => l.left < x && l.right > x);
    if (!best || crossing.length < best.crossing.length) best = { x, crossing };
  }
  if (!best) return [lines];
  const { x, crossing } = best;
  const left = lines.filter((l) => l.right <= x);
  const right = lines.filter((l) => l.left >= x);
  // Side by side, both several lines long. A title or a footer may run across the gap.
  if (left.length < 3 || right.length < 3 || crossing.length > lines.length * 0.1) return [lines];
  const top = Math.min(...left.map((l) => l.top), ...right.map((l) => l.top));
  const above = crossing.filter((l) => l.middle < top);
  const below = crossing.filter((l) => l.middle >= top);
  return [above, left, right, below].filter((column) => column.length > 0);
}

/** One line on the page can be read as several pieces, side by side. */
function joinRows(pieces: Line[], height: number): Line[] {
  const rows: Line[][] = [];
  for (const piece of [...pieces].sort((a, b) => a.middle - b.middle)) {
    const row = rows[rows.length - 1];
    if (row && piece.middle - row[0].middle < height * 0.5) row.push(piece);
    else rows.push([piece]);
  }
  return rows.map((row) => {
    row.sort((a, b) => a.left - b.left);
    const left = row[0].left;
    const right = Math.max(...row.map((l) => l.right));
    return { ...row[0], text: row.map((l) => l.text).join(" "), left, right, width: right - left };
  });
}

function splitColumn(lines: Line[], height: number): { groups: Line[][]; startsIndented: boolean } {
  // Line to line, measured between middles: tops and heights vary with the letters in the line.
  const pitch = median(lines.slice(1).map((l, i) => l.middle - lines[i].middle)) || height * 1.4;
  const edge = median(lines.map((l) => l.left));
  const end = Math.max(...lines.map((l) => l.right));
  const indented = (l: Line) => l.left - edge > height * 0.6;

  const groups: Line[][] = [];
  for (const line of lines) {
    const group = groups[groups.length - 1];
    const previous = group?.[group.length - 1];
    const finished = previous !== undefined && ENDS_SENTENCE.test(previous.text);
    const startsNew =
      !previous ||
      line.middle - previous.middle > pitch * 1.4 ||
      startsListItem(line.text, group.map((l) => l.text).join(" ")) ||
      // An indented line begins a paragraph, but not each line of a passage that is all indented.
      (indented(line) && (!indented(previous) || finished)) ||
      // A line that stops well short of the edge was the last of its paragraph.
      (finished && end - previous.right > (end - edge) * 0.25);
    if (startsNew) groups.push([line]);
    else group.push(line);
  }
  return { groups, startsIndented: lines.length > 0 && indented(lines[0]) };
}

/** Adds the next line, putting a word broken across the two back together. */
function join(text: string, line: string): string {
  if (text === "") return line;
  if (/\p{Ll}-$/u.test(text) && /^\p{Ll}/u.test(line)) return text.slice(0, -1) + line;
  return `${text} ${line}`;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}
