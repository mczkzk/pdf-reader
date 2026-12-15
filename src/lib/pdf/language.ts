// Hiragana and katakana: only Japanese uses them, so they tell it from Chinese.
const KANA = /[぀-ヿ]/g;
const KANJI = /[一-鿿]/g;
const LATIN = /[A-Za-z]/g;

/**
 * Whether a page is written in Japanese, so needs no translation into it. A Japanese page
 * about programming is full of English words and code, so a third of its letters being
 * Japanese is enough; an English page that quotes a Japanese word or two stays English.
 */
export function isJapanese(text: string): boolean {
  const kana = text.match(KANA)?.length ?? 0;
  if (kana === 0) return false;
  const japanese = kana + (text.match(KANJI)?.length ?? 0);
  const latin = text.match(LATIN)?.length ?? 0;
  return japanese / (japanese + latin) >= 1 / 3;
}

// Enough kana for a few sentences: more than an English book has on a page that quotes Japanese.
const KANA_ON_A_JAPANESE_PAGE = 20;
const PAGES_LOOKED_AT = 12;

/**
 * Which pages to look at to tell a book's language: spread evenly over the book, so that the
 * cover, the table of contents or one chapter of code listings cannot decide it alone.
 */
export function pagesToSample(pageCount: number): number[] {
  const count = Math.min(PAGES_LOOKED_AT, pageCount);
  return Array.from({ length: count }, (_, i) => Math.floor(((i + 0.5) * pageCount) / count) + 1);
}

/**
 * Whether a book is written in Japanese, from the text of some of its pages. Judged for the
 * book and not only page by page: in a Japanese book about programming, a page of code or web
 * addresses is nearly all Latin letters, and would be taken for English on its own.
 */
export function isJapaneseBook(pageTexts: string[]): boolean {
  const withText = pageTexts.filter((text) => text.trim() !== "");
  if (withText.length === 0) return false;
  const japanese = withText.filter((text) => (text.match(KANA)?.length ?? 0) >= KANA_ON_A_JAPANESE_PAGE);
  return japanese.length * 2 >= withText.length;
}
