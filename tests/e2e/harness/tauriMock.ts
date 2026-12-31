// Stands in for the Rust side of the app (src-tauri) in the end-to-end tests: every command in
// the table of commands, backed by localStorage instead of SQLite, so a page reload acts like an
// app restart. It follows the Rust code's rules (what is refused, what is deleted together, the
// order of lists); error texts are copied from src-tauri/src/error.rs. Not followed: every book
// here has a fingerprint from the start (Rust fills it in on first reading), and page pictures
// are only checked and counted, not stored by page.
// Tests read `window.calls` to check what was called, and in what order.
import type { Annotation } from "@/lib/api/annotations";
import type { Bookmark } from "@/lib/api/bookmarks";
import type { Commands } from "@/lib/api/commands";
import { sortLikeLibrary, type DocumentEntry } from "@/lib/api/documents";
import type { ReadingProgress } from "@/lib/api/readingProgress";
import type { Cover } from "@/lib/api/covers";
import type { ModelNote } from "@/lib/ai/translate";
import type { RecognizedPage } from "@/lib/api/kindle";
import type { Summary } from "@/lib/api/summaries";
import type { PageTranslation } from "@/lib/api/translations";

import { makePdf } from "./makePdf";

// `contentHash` stands in for the fingerprint of the file's bytes (null: not read yet).
type Doc = Omit<DocumentEntry, "lastReadAt" | "fileExists"> & { contentHash: string | null };
export type Store = {
  docs: Doc[];
  progress: Record<number, ReadingProgress>;
  annotations: Annotation[];
  bookmarks: Bookmark[];
  translations: (PageTranslation & { documentId: number })[];
  summaries: (Summary & { documentId: number })[];
  covers: Cover[];
  nextId: number;
};

// The backups written since the page was loaded (which stands for one run of the app), each with when.
const backedUp = new Map<string, number>();
// Stands in for the settings file beside the database. Under a name of its own, so that a test
// can clear the window's storage of the app (as a new build of the app starts with) and keep it.
const SETTINGS_FILE = "settings-file";
const settingsFile = (): { autoBackup?: { folder: string | null } } => JSON.parse(localStorage.getItem(SETTINGS_FILE) ?? "{}");
const testWindow = window as unknown as { calls: string[]; copiedPictures: number[] };
// What the reader picks in macOS's window chooser and what is then read from the window. Tests set
// it as `window.kindle`: `picks` is the title of the window, `null` for a closed chooser, or the
// error of a refused pick.
export type FakeKindle = { picks: string | null | { refused: string }; page?: RecognizedPage | { refused: string } };
const kindle = () => (window as unknown as { kindle?: FakeKindle }).kindle ?? { picks: null };
let kindleWatched = false;
const KINDLE_FILE = "kindle-file";
const kindleFile = (): Record<string, string[]> => JSON.parse(localStorage.getItem(KINDLE_FILE) ?? "{}");
const KINDLE_NOTES = "kindle-notes";
const kindleNotes = (): Record<string, ModelNote[]> => JSON.parse(localStorage.getItem(KINDLE_NOTES) ?? "{}");
function kindleFingerprint(paragraph: string): string {
  const words = paragraph.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  return `${words.length}-${[...words].reduce((sum, ch, i) => (sum * 31 + ch.charCodeAt(0) + i) % 1_000_000_007, 7)}`;
}
// The sizes in bytes of the page pictures saved for copying.
const pictures: number[] = [];
testWindow.calls = [];

// "Book with contents" has a table of contents, links and short pages; "Plain book" has pages of
// ordinary English paragraphs; "Moved book" points at a file that is gone.
function initialStore(): Store {
  const doc = (id: number, filePath: string, title: string): Doc => ({
    id,
    filePath,
    title,
    author: null,
    pageCount: 40,
    language: null,
    languageByReader: false,
    contentHash: contentOf(filePath),
    createdAt: `2026-01-0${id}T00:00:00.000Z`,
    updatedAt: `2026-01-0${id}T00:00:00.000Z`,
  });
  return {
    docs: [doc(1, "/books/contents.pdf", "Book with contents"), doc(2, "/books/plain.pdf", "Plain book"), doc(3, "/old/moved.pdf", "Moved book")],
    progress: {},
    annotations: [],
    bookmarks: [],
    translations: [],
    summaries: [],
    covers: [],
    nextId: 10,
  };
}

const load = (): Store => JSON.parse(localStorage.getItem("store") ?? "null") ?? initialStore();
const save = (s: Store) => localStorage.setItem("store", JSON.stringify(s));
// The harness has no real files: anything under /old/ is "gone", and only .pdf names are PDFs.
const fileExists = (path: string) => !path.startsWith("/old/");
// A file's content is taken to be its name: moved to another folder it is the same file, under
// another name it is a different one.
const contentOf = (path: string) => path.split("/").pop()!;
const now = () => new Date().toISOString();

function entry(d: Doc, s: Store): DocumentEntry {
  const { contentHash: _, ...shown } = d;
  return { ...shown, lastReadAt: s.progress[d.id]?.lastReadAt ?? null, fileExists: fileExists(d.filePath) };
}

/** The document, or the error the Rust side gives for an id that is not in the library. */
function doc(s: Store, id: number): Doc {
  const d = s.docs.find((x) => x.id === id);
  if (!d) throw `この本は本棚にありません (id ${id})`;
  return d;
}

function ensurePdf(path: string) {
  if (!fileExists(path)) throw `ファイルが ${path} に見つかりません。移動または削除された可能性があります`;
  if (!/\.pdf$/i.test(path)) throw `${path} は PDF ファイルではありません`;
}

function ensureNotAnotherBook(s: Store, id: number, path: string) {
  if (s.docs.some((o) => o.id !== id && o.filePath === path)) throw `${path} は、すでに別の本として本棚にあります`;
}

type Handlers = { [K in keyof Commands]: (s: Store, args: Commands[K]["args"]) => Commands[K]["result"] };

const handlers: Handlers = {
  list_documents: (s) => sortLikeLibrary(s.docs.map((d) => entry(d, s))),
  take_opened_files() {
    // Tests put the paths "opened from Finder" on `window.openedFiles`. Each is handed over once.
    const holder = window as unknown as { openedFiles?: string[] };
    const paths = holder.openedFiles ?? [];
    holder.openedFiles = [];
    return paths;
  },
  add_document(s, { path }) {
    ensurePdf(path);
    // Adding the same file twice gives the entry already there.
    let d = s.docs.find((x) => x.filePath === path);
    if (!d) {
      const title = path.split("/").pop()!.replace(/\.pdf$/i, "");
      d = { id: s.nextId++, filePath: path, title, author: null, pageCount: 0, language: null, languageByReader: false, contentHash: contentOf(path), createdAt: now(), updatedAt: now() };
      s.docs.push(d);
    }
    return entry(d, s);
  },
  update_document_metadata(s, { id, title, author, pageCount }) {
    Object.assign(doc(s, id), { title: title ?? doc(s, id).title, author, pageCount, updatedAt: now() });
    return entry(doc(s, id), s);
  },
  read_document_file(s, { id }) {
    const d = doc(s, id);
    if (!fileExists(d.filePath)) throw `ファイルが ${d.filePath} に見つかりません。移動または削除された可能性があります`;
    // A file named like an order number, as downloaded books are, with its real title inside.
    const info = d.filePath.includes("978-") ? { title: "The Real Title", author: "A. Writer" } : undefined;
    return makePdf(40, { outline: d.filePath === "/books/contents.pdf", info, japanese: d.filePath.includes("japanese"), printedNumbers: d.filePath.includes("printed-numbers"), lists: d.filePath.includes("lists") }).buffer as ArrayBuffer;
  },
  compare_document_file(s, { id, path }) {
    ensurePdf(path);
    ensureNotAnotherBook(s, id, path);
    const known = doc(s, id).contentHash;
    return known === null ? "unknown" : known === contentOf(path) ? "same" : "different";
  },
  relink_document(s, { id, path }) {
    ensurePdf(path);
    ensureNotAnotherBook(s, id, path);
    // The cover was drawn from the old file.
    s.covers = s.covers.filter((c) => c.documentId !== id);
    // The page count is cleared so the viewer reads it again from the new file.
    // The language is looked at again in the new file, unless the reader chose it.
    const language = doc(s, id).languageByReader ? doc(s, id).language : null;
    Object.assign(doc(s, id), { filePath: path, pageCount: 0, language, contentHash: contentOf(path), updatedAt: now() });
    return entry(doc(s, id), s);
  },
  set_document_language(s, { id, language, byReader }) {
    const d = doc(s, id);
    // The app's guess gives way to what the reader chose.
    if (byReader || !d.languageByReader) Object.assign(d, { language, languageByReader: byReader, updatedAt: now() });
    if (byReader && language === "english") {
      // Pages left out only because of the book's language are open again.
      s.translations = s.translations.filter((t) => !(t.documentId === id && t.data.alreadyJapanese && !t.data.languageByReader));
    }
    return entry(d, s);
  },
  remove_document(s, { id }) {
    doc(s, id);
    // Everything saved about the book goes with it.
    s.docs = s.docs.filter((d) => d.id !== id);
    delete s.progress[id];
    s.annotations = s.annotations.filter((a) => a.documentId !== id);
    s.bookmarks = s.bookmarks.filter((b) => b.documentId !== id);
    s.translations = s.translations.filter((t) => t.documentId !== id);
    s.summaries = s.summaries.filter((x) => x.documentId !== id);
    s.covers = s.covers.filter((c) => c.documentId !== id);
    return null;
  },

  get_reading_progress: (s, { id }) => s.progress[id] ?? null,
  save_reading_progress(s, { id, position }) {
    doc(s, id);
    return (s.progress[id] = { ...position, lastReadAt: now() });
  },

  list_annotations: (s, { id }) =>
    s.annotations.filter((a) => a.documentId === id).sort((a, b) => a.pageNumber - b.pageNumber || a.id - b.id),
  create_annotation(s, { id, annotation }) {
    doc(s, id);
    const created = { ...annotation, id: s.nextId++, documentId: id, createdAt: now(), updatedAt: now() } as Annotation;
    s.annotations.push(created);
    return created;
  },
  update_annotation(s, { annotationId, annotation }) {
    const a = s.annotations.find((x) => x.id === annotationId);
    if (!a) throw `この注釈は見つかりません (id ${annotationId})`;
    // Page and kind stay as they were.
    Object.assign(a, { color: annotation.color, data: annotation.data, text: annotation.text, updatedAt: now() });
    return a;
  },
  delete_annotation(s, { annotationId }) {
    if (!s.annotations.some((x) => x.id === annotationId)) throw `この注釈は見つかりません (id ${annotationId})`;
    s.annotations = s.annotations.filter((x) => x.id !== annotationId);
    return null;
  },
  restore_annotation(s, { annotation }) {
    doc(s, annotation.documentId);
    if (s.annotations.some((x) => x.id === annotation.id)) throw "データベースでエラーが起きました: UNIQUE constraint failed: annotations.id";
    s.annotations.push(annotation);
    return annotation;
  },

  list_bookmarks: (s, { id }) => s.bookmarks.filter((b) => b.documentId === id).sort((a, b) => a.pageNumber - b.pageNumber),
  add_bookmark(s, { id, pageNumber }) {
    doc(s, id);
    // Bookmarking a page twice gives the bookmark already there.
    let b = s.bookmarks.find((x) => x.documentId === id && x.pageNumber === pageNumber);
    if (!b) {
      b = { id: s.nextId++, documentId: id, pageNumber, createdAt: now() };
      s.bookmarks.push(b);
    }
    return b;
  },
  remove_bookmark(s, { bookmarkId }) {
    if (!s.bookmarks.some((b) => b.id === bookmarkId)) throw `このブックマークは見つかりません (id ${bookmarkId})`;
    s.bookmarks = s.bookmarks.filter((b) => b.id !== bookmarkId);
    return null;
  },

  get_page_translation: (s, { id, pageNumber }) =>
    s.translations.find((t) => t.documentId === id && t.pageNumber === pageNumber) ?? null,
  list_translated_pages: (s, { id }) =>
    s.translations.filter((t) => t.documentId === id).map((t) => t.pageNumber).sort((a, b) => a - b),
  save_page_translation(s, { id, pageNumber, model, data }) {
    doc(s, id);
    const saved = { documentId: id, pageNumber, model, data, createdAt: now() };
    s.translations = [...s.translations.filter((t) => !(t.documentId === id && t.pageNumber === pageNumber)), saved];
    return saved;
  },

  list_covers: (s) => [...s.covers].sort((a, b) => a.documentId - b.documentId),
  save_cover(s, { id, image }) {
    if (!image.startsWith("data:image/jpeg;base64,") || image.length > 400_000) {
      throw "アプリの内部でやりとりが正しくありません (表紙の画像ではありません)";
    }
    doc(s, id);
    s.covers = [...s.covers.filter((c) => c.documentId !== id), { documentId: id, image }];
    return null;
  },

  get_summary: (s, { id, firstPage, lastPage }) =>
    s.summaries.find((x) => x.documentId === id && x.firstPage === firstPage && x.lastPage === lastPage) ?? null,
  list_summaries: (s, { id }) =>
    s.summaries.filter((x) => x.documentId === id).sort((a, b) => a.firstPage - b.firstPage || a.lastPage - b.lastPage),
  save_summary(s, { id, summary }) {
    doc(s, id);
    const saved = { ...summary, documentId: id, createdAt: now() };
    s.summaries = [
      ...s.summaries.filter((x) => !(x.documentId === id && x.firstPage === summary.firstPage && x.lastPage === summary.lastPage)),
      saved,
    ];
    return saved;
  },

  // Page pictures are not kept: only their sizes in bytes, in the order they were saved.
  clear_page_pictures() {
    pictures.length = 0;
    return null;
  },
  save_page_picture(_s, png) {
    // Like Rust, only a PNG is taken.
    if (!(png[0] === 0x89 && png[1] === 0x50 && png[2] === 0x4e && png[3] === 0x47)) throw "アプリの内部でやりとりが正しくありません (png)";
    pictures.push(png.length);
    return null;
  },
  copy_page_pictures() {
    testWindow.copiedPictures = [...pictures];
    return pictures.length;
  },

  // Tests that are about it set `window.macTranslation`: what some sentences become (others get a
  // plain stand-in). Without it, this is a Mac that cannot translate.
  translate_with_mac(_s, { sentences }) {
    const { macTranslation } = window as unknown as { macTranslation?: Record<string, string> };
    return macTranslation ? sentences.map((s) => macTranslation[s] ?? "Mac の訳。") : null;
  },

  open_kindle_window: () => null,
  pick_kindle_window() {
    const { picks } = kindle();
    if (picks !== null && typeof picks === "object") throw picks.refused;
    if (picks !== null) kindleWatched = true;
    return picks;
  },
  read_kindle_page() {
    if (!kindleWatched) throw "Kindle のウィンドウが選ばれていません";
    const { page } = kindle();
    if (page && "refused" in page) throw page.refused;
    return page ?? { width: 1800, height: 1200, lines: [] };
  },
  stop_kindle() {
    kindleWatched = false;
    return null;
  },
  recall_kindle_notes(_s, { paragraphs }) {
    const saved = kindleNotes();
    return paragraphs.map((p) => saved[kindleFingerprint(p)] ?? null);
  },
  keep_kindle_notes(_s, { paragraph, notes }) {
    localStorage.setItem(KINDLE_NOTES, JSON.stringify({ ...kindleNotes(), [kindleFingerprint(paragraph)]: notes }));
    return null;
  },
  // Stands in for the file of its own beside the library. Rust saves a fingerprint made of the
  // letters and digits; here it is their number and sum, which also cannot be read back.
  recall_kindle_translations(_s, { paragraphs }) {
    const saved = kindleFile();
    return paragraphs.map((p) => saved[kindleFingerprint(p)] ?? null);
  },
  keep_kindle_translation(_s, { paragraph, translations }) {
    localStorage.setItem(KINDLE_FILE, JSON.stringify({ ...kindleFile(), [kindleFingerprint(paragraph)]: translations }));
    return null;
  },

  // No real files here: the tests only check that these are called, and with what.
  export_backup: () => null,
  import_backup: () => "/data/library.before-restore.bak.db",
  // A folder named as on a disk that is not connected is not there, like in Rust.
  get_auto_backup_choice() {
    return settingsFile().autoBackup ?? null;
  },
  set_auto_backup_folder(_s, { folder }) {
    localStorage.setItem(SETTINGS_FILE, JSON.stringify({ ...settingsFile(), autoBackup: { folder } }));
    return null;
  },
  auto_backup(_s, { folder, day }) {
    if (folder.startsWith("/Volumes/Unplugged")) return { status: "missing" };
    // Like the Rust side: written once, then "unchanged" for as long as this run of the app
    // lasts (the tests change nothing in between that would call for another).
    const path = `${folder}/pdf-reader-auto-${day}.db`;
    const savedAt = backedUp.get(path);
    if (savedAt !== undefined) return { status: "unchanged", savedAt };
    backedUp.set(path, Date.now());
    return { status: "written", path, savedAt: Date.now() };
  },
};

/** Takes the place of Tauri's `invoke`. A refused command rejects with its text, like Tauri. */
export async function invoke<K extends keyof Commands>(command: K, args: Commands[K]["args"]): Promise<Commands[K]["result"]> {
  testWindow.calls.push(command);
  // The answer comes in a later turn of the event loop, as it does from Rust, never within the
  // click or key press that asked. React treats the two differently: what is set while a click
  // is being handled is drawn at once, what is set later is drawn together. A sticky note that
  // could not be placed in the app passed its test here for as long as answers came at once.
  await new Promise((resolve) => setTimeout(resolve, 0));
  const store = load();
  const result = handlers[command](store, args);
  save(store);
  return result;
}
