import { call } from "./commands";

// Mirrors `Bookmark` in src-tauri/src/db/bookmarks.rs.
export type Bookmark = {
  id: number;
  documentId: number;
  pageNumber: number;
  createdAt: string;
};

export function listBookmarks(documentId: number): Promise<Bookmark[]> {
  return call("list_bookmarks", { id: documentId });
}

/** Bookmarking a page that already has one returns the existing bookmark. */
export function addBookmark(documentId: number, pageNumber: number): Promise<Bookmark> {
  return call("add_bookmark", { id: documentId, pageNumber });
}

export async function removeBookmark(bookmarkId: number): Promise<void> {
  await call("remove_bookmark", { bookmarkId });
}
