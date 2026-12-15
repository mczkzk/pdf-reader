import { call } from "./commands";

// Mirrors `DocumentEntry` in src-tauri/src/commands.rs.
export type DocumentEntry = {
  id: number;
  filePath: string;
  title: string;
  author: string | null;
  // 0 until the PDF has been opened once and its pages counted.
  pageCount: number;
  createdAt: string;
  updatedAt: string;
  lastReadAt: string | null;
  fileExists: boolean;
};

export function listDocuments(): Promise<DocumentEntry[]> {
  return call("list_documents", {});
}

export function addDocument(path: string): Promise<DocumentEntry> {
  return call("add_document", { path });
}

export function updateDocumentMetadata(
  id: number,
  // `title: null` keeps the title the book has.
  metadata: { title: string | null; author: string | null; pageCount: number },
): Promise<DocumentEntry> {
  return call("update_document_metadata", { id, ...metadata });
}

// Mirrors `FileMatch` in src-tauri/src/commands.rs. "unknown": the book's own file has not been
// read since the app started keeping fingerprints, so there is nothing to compare with.
export type FileMatch = "same" | "different" | "unknown";

/** Whether the file at `path` is, byte for byte, the PDF the book was made from. */
export function compareDocumentFile(id: number, path: string): Promise<FileMatch> {
  return call("compare_document_file", { id, path });
}

/** Points the entry at a file that was moved or renamed. Title and reading position are kept. */
export function relinkDocument(id: number, path: string): Promise<DocumentEntry> {
  return call("relink_document", { id, path });
}

/** Removes the entry and what was saved about it. The PDF file itself is not touched. */
export async function removeDocument(id: number): Promise<void> {
  await call("remove_document", { id });
}

export async function readDocumentFile(id: number): Promise<Uint8Array> {
  // The command sends raw bytes, which Tauri delivers as an ArrayBuffer.
  const buffer = await call("read_document_file", { id });
  return new Uint8Array(buffer);
}

/** The same order as `documents::list` in src-tauri: recently read first, then newest added. */
export function sortLikeLibrary(documents: DocumentEntry[]): DocumentEntry[] {
  return [...documents].sort((a, b) => {
    if ((a.lastReadAt === null) !== (b.lastReadAt === null)) return a.lastReadAt === null ? 1 : -1;
    if (a.lastReadAt !== b.lastReadAt) return (b.lastReadAt ?? "").localeCompare(a.lastReadAt ?? "");
    if (a.createdAt !== b.createdAt) return b.createdAt.localeCompare(a.createdAt);
    return b.id - a.id;
  });
}
