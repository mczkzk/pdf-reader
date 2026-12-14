// Stands in for the Rust side of the app (src-tauri) in the end-to-end tests: every command the
// frontend calls (error texts are copied from src-tauri/src/error.rs), backed by localStorage instead of SQLite, so a page reload acts like an app
// restart. Tests read `window.calls` to check what was called, and in what order.
import { makePdf } from "./makePdf";

type Doc = { id: number; filePath: string; title: string; author: null; pageCount: number; createdAt: string; updatedAt: string };
type Store = {
  docs: Doc[];
  progress: Record<number, Record<string, unknown>>;
  annotations: Record<string, unknown>[];
  bookmarks: { id: number; documentId: number; pageNumber: number; createdAt: string }[];
  translations: Record<string, unknown>;
  summaries: Record<string, Record<string, unknown>>;
  nextId: number;
  nextDocId: number;
};

const testWindow = window as unknown as { calls: string[] };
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
    createdAt: `2026-01-0${id}T00:00:00.000Z`,
    updatedAt: "",
  });
  return {
    docs: [doc(1, "/books/contents.pdf", "Book with contents"), doc(2, "/books/plain.pdf", "Plain book"), doc(3, "/old/moved.pdf", "Moved book")],
    progress: {},
    annotations: [],
    bookmarks: [],
    translations: {},
    summaries: {},
    nextId: 1,
    nextDocId: 4,
  };
}

const load = (): Store => JSON.parse(localStorage.getItem("store") ?? "null") ?? initialStore();
const save = (s: Store) => localStorage.setItem("store", JSON.stringify(s));
const fileExists = (path: string) => !path.startsWith("/old/");
const entry = (d: Doc, s: Store) => ({
  ...d,
  lastReadAt: (s.progress[d.id]?.lastReadAt as string | undefined) ?? null,
  fileExists: fileExists(d.filePath),
});

// Arguments arrive as the frontend sends them; the harness trusts their shape like Tauri would.
export async function invoke(cmd: string, args: any = {}): Promise<unknown> {
  testWindow.calls.push(cmd);
  const s = load();
  const doc = () => {
    const d = s.docs.find((x) => x.id === args.id);
    if (!d) throw `この本はライブラリにありません (id ${args.id})`;
    return d;
  };
  const now = new Date().toISOString();
  switch (cmd) {
    case "list_documents":
      return s.docs
        .map((d) => entry(d, s))
        .sort((a, b) => (b.lastReadAt ?? "").localeCompare(a.lastReadAt ?? "") || b.createdAt.localeCompare(a.createdAt));
    case "read_document_file": {
      const d = doc();
      if (!fileExists(d.filePath)) throw `ファイルが ${d.filePath} に見つかりません。移動または削除された可能性があります`;
      return makePdf(40, d.id === 1).buffer;
    }
    case "add_document": {
      // Adding the same file twice gives the entry already there, like the real library.
      let d = s.docs.find((x) => x.filePath === args.path);
      if (!d) {
        const title = String(args.path).split("/").pop()!.replace(/\.pdf$/i, "");
        d = { id: s.nextDocId++, filePath: args.path, title, author: null, pageCount: 0, createdAt: now, updatedAt: now };
        s.docs.push(d);
        save(s);
      }
      return entry(d, s);
    }
    case "update_document_metadata":
      return entry(doc(), s);
    case "get_reading_progress":
      return s.progress[args.id] ?? null;
    case "save_reading_progress":
      doc();
      s.progress[args.id] = { ...args.position, lastReadAt: now };
      save(s);
      return s.progress[args.id];
    case "relink_document": {
      const d = doc();
      if (s.docs.some((o) => o.id !== d.id && o.filePath === args.path)) throw `${args.path} は、すでに別の本としてライブラリにあります`;
      d.filePath = args.path;
      d.pageCount = 0;
      save(s);
      return entry(d, s);
    }
    case "remove_document":
      doc();
      s.docs = s.docs.filter((d) => d.id !== args.id);
      save(s);
      return null;
    case "list_annotations":
      return s.annotations.filter((a) => a.documentId === args.id);
    case "create_annotation": {
      const created = { ...args.annotation, id: s.nextId++, documentId: args.id, createdAt: now, updatedAt: now };
      s.annotations.push(created);
      save(s);
      return created;
    }
    case "update_annotation": {
      const a = s.annotations.find((x) => x.id === args.annotationId);
      if (!a) throw `この注釈は見つかりません (id ${args.annotationId})`;
      Object.assign(a, { color: args.annotation.color, data: args.annotation.data, text: args.annotation.text, updatedAt: now });
      save(s);
      return a;
    }
    case "delete_annotation":
      s.annotations = s.annotations.filter((x) => x.id !== args.annotationId);
      save(s);
      return null;
    case "restore_annotation":
      s.annotations.push(args.annotation);
      save(s);
      return args.annotation;
    case "list_bookmarks":
      return s.bookmarks.filter((b) => b.documentId === args.id).sort((a, b) => a.pageNumber - b.pageNumber);
    case "add_bookmark": {
      let b = s.bookmarks.find((x) => x.documentId === args.id && x.pageNumber === args.pageNumber);
      if (!b) {
        b = { id: s.nextId++, documentId: args.id, pageNumber: args.pageNumber, createdAt: now };
        s.bookmarks.push(b);
        save(s);
      }
      return b;
    }
    case "remove_bookmark":
      s.bookmarks = s.bookmarks.filter((b) => b.id !== args.bookmarkId);
      save(s);
      return null;
    case "get_page_translation":
      return s.translations[`${args.id}:${args.pageNumber}`] ?? null;
    case "list_translated_pages":
      return Object.keys(s.translations)
        .filter((k) => k.startsWith(`${args.id}:`))
        .map((k) => Number(k.split(":")[1]))
        .sort((a, b) => a - b);
    case "save_page_translation": {
      const t = { pageNumber: args.pageNumber, model: args.model, data: args.data, createdAt: now };
      s.translations[`${args.id}:${args.pageNumber}`] = t;
      save(s);
      return t;
    }
    case "get_summary":
      return s.summaries[`${args.id}:${args.firstPage}:${args.lastPage}`] ?? null;
    case "list_summaries":
      return Object.entries(s.summaries)
        .filter(([k]) => k.startsWith(`${args.id}:`))
        .map(([, v]) => v);
    case "save_summary": {
      const v = { ...args.summary, createdAt: now };
      s.summaries[`${args.id}:${v.firstPage}:${v.lastPage}`] = v;
      save(s);
      return v;
    }
    case "export_backup":
      return null;
    case "import_backup":
      return "/data/library.before-restore.bak.db";
  }
  throw new Error(`the test harness does not handle the command ${cmd}`);
}
