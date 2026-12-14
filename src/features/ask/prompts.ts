// How a passage is studied with an outside AI: an explanation first, with something to look at
// and try out when the reader wants one, and a quiz afterward, in the same chat.

const EXPLAIN = "これはどういうことか、何を言おうとしているのかを、初心者にも分かるように丁寧に解説してください。";
const WITH_VISUAL =
  "あわせて、仕組みが目で見て分かるように、自分で動かして確かめられるインタラクティブなビジュアルも作ってください。";

/** For the reader to paste once the explanation has been read. */
export const QUIZ_FOLLOW_UP =
  "ここまでの内容について、私の理解度を確かめる問題を作ってください。1 問ずつ出題し、私の答えを待ってから採点と解説をしてください。";

/** Which book and chapter the passage is from, so the AI knows its context. */
export type ReadingContext = { bookTitle: string; chapterTitle: string | null };

/** What goes along with the question, as pictures the reader pastes: one page (or part of it), or several. */
export type Passage = { pageNumber: number } | { firstPage: number; lastPage: number };

/** The question to send. The pictures are pasted by the reader, so they are only referred to. */
export function studyPrompt(context: ReadingContext, passage: Passage, withVisual: boolean): string {
  const book = `「${context.bookTitle}」${context.chapterTitle ? `の「${context.chapterTitle}」` : ""}`;
  const pages = "pageNumber" in passage ? `${passage.pageNumber} ページ` : `${passage.firstPage}〜${passage.lastPage} ページ`;
  const pictures = "pageNumber" in passage ? "貼り付けた画像 (この本の一部)" : `貼り付けた画像 (この本の ${pages}、順番どおり)`;
  return [`本${book} (${pages}) を読んでいます。${pictures}について質問です。`, EXPLAIN, ...(withVisual ? [WITH_VISUAL] : [])].join(
    "\n\n",
  );
}
