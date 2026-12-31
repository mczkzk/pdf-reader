import { invoke } from "@tauri-apps/api/core";

import type { Annotation, AnnotationInput } from "./annotations";
import type { Bookmark } from "./bookmarks";
import type { Cover } from "./covers";
import type { BookLanguage, DocumentEntry, FileMatch } from "./documents";
import type { ReadingPosition, ReadingProgress } from "./readingProgress";
import type { ModelNote } from "@/lib/ai/translate";

import type { RecognizedPage } from "./kindle";
import type { Summary } from "./summaries";
import type { PageTranslation, TranslationData } from "./translations";

// Mirrors `AutoBackupResult` in src-tauri/src/commands.rs. "missing": the folder is not there.
// `savedAt`: when today's backup file was last written (milliseconds since 1970), read from the
// file itself.
export type AutoBackupResult =
  | { status: "written"; path: string; savedAt: number }
  | { status: "unchanged"; savedAt: number }
  | { status: "missing" };

// Mirrors `AutoBackupChoice` in src-tauri/src/settings.rs. `folder: null`: turned off by the
// reader. (No choice at all, `null` in place of this, means never chosen on this Mac.)
export type AutoBackupChoice = { folder: string | null };

/**
 * Every command of the Rust side (src-tauri/src/commands.rs, registered in lib.rs), with the
 * arguments it takes and what it answers. The wrappers in this folder call through this table,
 * and the stand-in used by the end-to-end tests implements it, so a change made in this table
 * shows up as a type error in both. Nothing checks the table against the Rust code: when a
 * command changes there, this table is changed by hand.
 */
export type Commands = {
  list_documents: { args: Record<string, never>; result: DocumentEntry[] };
  add_document: { args: { path: string }; result: DocumentEntry };
  take_opened_files: { args: Record<string, never>; result: string[] };
  update_document_metadata: {
    args: { id: number; title: string | null; author: string | null; pageCount: number };
    result: DocumentEntry;
  };
  read_document_file: { args: { id: number }; result: ArrayBuffer };
  compare_document_file: { args: { id: number; path: string }; result: FileMatch };
  relink_document: { args: { id: number; path: string }; result: DocumentEntry };
  set_document_language: { args: { id: number; language: BookLanguage; byReader: boolean }; result: DocumentEntry };
  remove_document: { args: { id: number }; result: null };

  get_reading_progress: { args: { id: number }; result: ReadingProgress | null };
  save_reading_progress: { args: { id: number; position: ReadingPosition }; result: ReadingProgress };

  list_annotations: { args: { id: number }; result: Annotation[] };
  create_annotation: { args: { id: number; annotation: AnnotationInput }; result: Annotation };
  update_annotation: { args: { annotationId: number; annotation: AnnotationInput }; result: Annotation };
  delete_annotation: { args: { annotationId: number }; result: null };
  restore_annotation: { args: { annotation: Annotation }; result: Annotation };

  list_bookmarks: { args: { id: number }; result: Bookmark[] };
  add_bookmark: { args: { id: number; pageNumber: number }; result: Bookmark };
  remove_bookmark: { args: { bookmarkId: number }; result: null };

  get_page_translation: { args: { id: number; pageNumber: number }; result: PageTranslation | null };
  list_translated_pages: { args: { id: number }; result: number[] };
  save_page_translation: {
    args: { id: number; pageNumber: number; model: string; data: TranslationData };
    result: PageTranslation;
  };

  get_summary: { args: { id: number; firstPage: number; lastPage: number }; result: Summary | null };
  list_summaries: { args: { id: number }; result: Summary[] };
  save_summary: { args: { id: number; summary: Omit<Summary, "createdAt"> }; result: Summary };

  list_covers: { args: Record<string, never>; result: Cover[] };
  save_cover: { args: { id: number; image: string }; result: null };

  // Pictures of pages to paste into an outside AI (src-tauri/src/page_pictures.rs). The picture
  // itself travels as the raw body of the call, with its page number in a header.
  clear_page_pictures: { args: Record<string, never>; result: null };
  save_page_picture: { args: Uint8Array; result: null };
  copy_page_pictures: { args: Record<string, never>; result: number };

  translate_with_mac: { args: { sentences: string[] }; result: string[] | null };

  // Reading the page shown in Kindle for Mac (src-tauri/src/kindle).
  open_kindle_window: { args: Record<string, never>; result: null };
  pick_kindle_window: { args: Record<string, never>; result: string | null };
  read_kindle_page: { args: Record<string, never>; result: RecognizedPage };
  stop_kindle: { args: Record<string, never>; result: null };
  recall_kindle_translations: { args: { paragraphs: string[] }; result: (string[] | null)[] };
  keep_kindle_translation: { args: { paragraph: string; model: string; translations: string[] }; result: null };
  recall_kindle_notes: { args: { paragraphs: string[] }; result: (ModelNote[] | null)[] };
  keep_kindle_notes: { args: { paragraph: string; model: string; notes: ModelNote[] }; result: null };

  export_backup: { args: { path: string }; result: null };
  import_backup: { args: { path: string }; result: string };
  auto_backup: { args: { folder: string; day: string }; result: AutoBackupResult };
  get_auto_backup_choice: { args: Record<string, never>; result: AutoBackupChoice | null };
  set_auto_backup_folder: { args: { folder: string | null }; result: null };
};

/** Like `call`, for a command that takes raw bytes, with what describes them in headers. */
export function callWithBytes<K extends keyof Commands>(
  command: K,
  bytes: Commands[K]["args"] & Uint8Array,
  headers: Record<string, string>,
): Promise<Commands[K]["result"]> {
  return invoke<Commands[K]["result"]>(command, bytes, { headers });
}

/** Calls a command of the Rust side. A failure rejects with a Japanese sentence for the reader. */
export function call<K extends keyof Commands>(command: K, args: Commands[K]["args"]): Promise<Commands[K]["result"]> {
  return invoke<Commands[K]["result"]>(command, args);
}
