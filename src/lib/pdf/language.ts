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
