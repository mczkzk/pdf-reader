import type { RecognizedLine, RecognizedPage } from "@/lib/api/kindle";
import { startsListItem } from "@/lib/pdf/pageSegments";

type Line = RecognizedLine & { right: number; middle: number };

// Kindle's own words around the page: its name in the title bar,
// "Page 12 of 300", "Location 1234", "35%", "5 mins left in chapter".
const KINDLE_FURNITURE = /^(?:kindle\b.{0,3}|(?:page|loc(?:ation)?\.?)\s+[\d,]+(?:\s+of\s+[\d,]+)?|\d{1,3}\s?%|.{0,24}\bleft in (?:chapter|book))(?:\s*[•·|-]?\s*\d{1,3}\s?%)?$/i;
export const ENDS_SENTENCE = /[.!?:。！？]["'”’)\]]?$/;

/** Where in the book Kindle says the page is, if it is set to show that. */
export type Position = { unit: "page" | "location"; number: number };

export function positionOf(page: RecognizedPage): Position | null {
  for (const line of page.lines) {
    const text = line.text.trim();
    const [, unit, number] = /^(page|loc(?:ation)?\.?)\s+([\d,]+)/i.exec(text) ?? [];
    if (unit && KINDLE_FURNITURE.test(text)) {
      return { unit: unit.toLowerCase() === "page" ? "page" : "location", number: Number(number.replace(/,/g, "")) };
    }
  }
  return null;
}

/**
 * Puts the lines read from a picture of a page back together into paragraphs.
 * Kept apart from `segmentPage`, which does this for PDFs: a PDF gives exact text sizes, but the
 * heights read from a picture vary by half between lines of the same size (measured), and books in
 * Kindle mark a paragraph by indenting its first line, often with no wider gap.
 */
export function paragraphsOf(page: RecognizedPage): string[] {
  const read = page.lines
    .filter((l) => l.text.trim() !== "" && !KINDLE_FURNITURE.test(l.text.trim()))
    .map((l): Line => ({ ...l, text: l.text.trim(), right: l.left + l.width, middle: l.top + l.height / 2 }));
  const pieces = withoutRunningTitle(read);
  if (pieces.length === 0) return [];
  const height = median(pieces.map((l) => l.height));

  const paragraphs: string[] = [];
  let unfinished = false;
  for (const column of columnsOf(pieces, page.width)) {
    const lines = joinRows(column, height);
    const groups = splitColumn(lines, height);
    groups.forEach((group, i) => {
      const text = group.reduce((all, line) => join(all, line.text), "");
      // A paragraph cut off at the foot of a column goes on at the top of the next one.
      // Only when it goes on in the middle of a sentence: a column may as well begin with a figure.
      if (i === 0 && unfinished && /^\p{Ll}/u.test(text)) paragraphs.push(join(paragraphs.pop() ?? "", text));
      else paragraphs.push(text);
    });
    unfinished = !ENDS_SENTENCE.test(paragraphs[paragraphs.length - 1]);
  }
  return paragraphs;
}

/** Leaves out the book's title that is printed small, in capitals, above the text of every page. */
function withoutRunningTitle(lines: Line[]): Line[] {
  const [first, second] = [...lines].sort((a, b) => a.middle - b.middle);
  if (!first || !second) return lines;
  const small = first.height < median(lines.map((l) => l.height)) * 0.9;
  const apart = second.middle - first.middle > first.height * 2;
  return small && apart && !/\p{Ll}/u.test(first.text) ? lines.filter((l) => l !== first) : lines;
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

function splitColumn(lines: Line[], height: number): Line[][] {
  // Line to line, measured between middles: tops and heights vary with the letters in the line.
  // On a page with only a few lines, set far apart, that would be the gap between paragraphs.
  const pitch = Math.min(median(lines.slice(1).map((l, i) => l.middle - lines[i].middle)) || Infinity, height * 2);
  // Runs of lines with no wider gap between them. How far a line could have gone is told from its
  // own run: a list or a box beside a figure can be narrower than the rest of the column.
  const runs: Line[][] = [];
  for (const line of lines) {
    const run = runs[runs.length - 1];
    if (run && line.middle - run[run.length - 1].middle <= pitch * 1.4) run.push(line);
    else runs.push([line]);
  }
  return runs.flatMap((run) => splitRun(run, height));
}

function splitRun(run: Line[], height: number): Line[][] {
  const end = Math.max(...run.map((l) => l.right));
  const groups: Line[][] = [];
  for (const line of run) {
    const group = groups[groups.length - 1];
    if (group && continues(group, line)) group.push(line);
    else groups.push([line]);
  }
  return groups;

  function continues(group: Line[], line: Line): boolean {
    const first = group[0];
    const previous = group[group.length - 1];
    if (startsListItem(line.text, group.map((l) => l.text).join(" "))) return false;
    // A line is only broken where the next word no longer fits. If it would have, the line was
    // ended on purpose: a heading, an item of a list, the last line of a paragraph.
    const word = line.text.split(" ")[0].length + 1;
    const wordWidth = (line.width / line.text.length) * word;
    if (previous.right + wordWidth * 1.2 < end) return false;
    // The further lines of a list's item stand under its words, not under its bullet.
    if (startsListItem(first.text, "")) return line.left > first.left + height * 0.5;
    // After a finished sentence, an indented line begins a paragraph. In the middle of one it does
    // not: bullets are sometimes not read, and this is then the second line of an item.
    if (ENDS_SENTENCE.test(previous.text) && line.left - previous.left > height * 0.6) return false;
    // A passage that is all indented goes on until the lines move back out.
    return !(ENDS_SENTENCE.test(previous.text) && group.length > 1 && previous.left - line.left > height * 0.6);
  }
}

/** Adds the next line, putting a word broken across the two back together. */
export function join(text: string, line: string): string {
  if (text === "") return line;
  if (/\p{Ll}-$/u.test(text) && /^\p{Ll}/u.test(line)) return text.slice(0, -1) + line;
  return `${text} ${line}`;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}
