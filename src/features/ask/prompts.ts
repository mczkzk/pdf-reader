// How a passage is studied with an outside AI: an explanation, with something to look at and
// try out when the reader wants one. What comes after (a quiz, more depth) the reader asks for
// in the chat itself.

const EXPLAIN = "これはどういうことか、何を言おうとしているのかを、初心者にも分かるように丁寧に解説してください。";
const WITH_VISUAL =
  "あわせて、仕組みが目で見て分かるように、自分で動かして確かめられるインタラクティブなビジュアルも作ってください。";

/** Which book and chapter the passage is from, so the AI knows its context. */
export type ReadingContext = { bookTitle: string; chapterTitle: string | null };

/** What goes along with the question, as pictures the reader pastes: one page (or part of it), or several. */
export type Passage =
  | { pageNumber: number }
  | { pages: number[] }
  /** Several framed parts: the page each is from, in the order the pictures go. */
  | { partsFrom: number[] };

/** Page numbers as a reader would say them: runs joined, like "2〜4、7". */
export function pageList(pages: number[]): string {
  const runs: string[] = [];
  for (let i = 0; i < pages.length; i++) {
    let end = i;
    while (pages[end + 1] === pages[end] + 1) end++;
    runs.push(end > i ? `${pages[i]}〜${pages[end]}` : `${pages[i]}`);
    i = end;
  }
  return runs.join("、");
}

/** The question to send. The pictures are pasted by the reader, so they are only referred to. */
export function studyPrompt(context: ReadingContext, passage: Passage, withVisual: boolean): string {
  const book = `「${context.bookTitle}」${context.chapterTitle ? `の「${context.chapterTitle}」` : ""}`;
  const pages =
    "pageNumber" in passage
      ? `${passage.pageNumber} ページ`
      : `${pageList("pages" in passage ? passage.pages : [...new Set(passage.partsFrom)])} ページ`;
  const pictures =
    "pageNumber" in passage
      ? "貼り付けた画像 (この本の一部)"
      : "pages" in passage
        ? `貼り付けた画像 (この本の ${pages}、順番どおり)`
        : `貼り付けた ${passage.partsFrom.length} 枚の画像 (この本の ${pages}の一部、順番どおり)`;
  return [`本${book} (${pages}) を読んでいます。${pictures}について質問です。`, EXPLAIN, ...(withVisual ? [WITH_VISUAL] : [])].join(
    "\n\n",
  );
}
