import { call } from "./commands";

/** A sentence of the page and its translation. `start` and `end` are positions in the page text. */
export type TranslatedSentence = { start: number; end: number; source: string; translation: string };
/**
 * An English expression worth learning, explained in Japanese. `start` and `end` are where it is
 * in the page text, or missing when the model's copy of it could not be found there.
 */
export type ExpressionNote = { expression: string; meaning: string; explanation: string; start?: number; end?: number };
export type TranslatedParagraph = { sentences: TranslatedSentence[] };
// The JSON stored per page. The database does not check its fields; this type defines them.
// `notes` is missing until the page has been read with the translation open: explanations take
// long to write, so only pages being read get them.
// `alreadyJapanese`: the page is in Japanese, so nothing was translated (no paragraphs, no notes).
// `languageByReader`: the reader said which language the page is in, because the app had guessed
// wrong; the app's own guess never replaces that.
export type TranslationData = {
  paragraphs: TranslatedParagraph[];
  notes?: ExpressionNote[];
  alreadyJapanese?: boolean;
  languageByReader?: boolean;
};

// Mirrors `PageTranslation` in src-tauri/src/db/translations.rs.
export type PageTranslation = {
  pageNumber: number;
  model: string;
  data: TranslationData;
  createdAt: string;
};

export function getPageTranslation(documentId: number, pageNumber: number): Promise<PageTranslation | null> {
  return call("get_page_translation", { id: documentId, pageNumber });
}

/** The pages that already have a saved translation. */
export function listTranslatedPages(documentId: number): Promise<number[]> {
  return call("list_translated_pages", { id: documentId });
}

export function savePageTranslation(
  documentId: number,
  pageNumber: number,
  model: string,
  data: TranslationData,
): Promise<PageTranslation> {
  return call("save_page_translation", { id: documentId, pageNumber, model, data });
}
