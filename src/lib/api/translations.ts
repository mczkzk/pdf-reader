import { invoke } from "@tauri-apps/api/core";

/** A sentence of the page and its translation. `start` and `end` are positions in the page text. */
export type TranslatedSentence = { start: number; end: number; source: string; translation: string };
export type TranslatedParagraph = { sentences: TranslatedSentence[] };
// The JSON stored per page. The database does not check its fields; this type defines them.
export type TranslationData = { paragraphs: TranslatedParagraph[] };

// Mirrors `PageTranslation` in src-tauri/src/db/translations.rs.
export type PageTranslation = {
  pageNumber: number;
  model: string;
  data: TranslationData;
  createdAt: string;
};

export function getPageTranslation(documentId: number, pageNumber: number): Promise<PageTranslation | null> {
  return invoke<PageTranslation | null>("get_page_translation", { id: documentId, pageNumber });
}

export function savePageTranslation(
  documentId: number,
  pageNumber: number,
  model: string,
  data: TranslationData,
): Promise<PageTranslation> {
  return invoke<PageTranslation>("save_page_translation", { id: documentId, pageNumber, model, data });
}
