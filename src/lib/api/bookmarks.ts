import { invoke } from "@tauri-apps/api/core";

// Mirrors `Bookmark` in src-tauri/src/db/bookmarks.rs.
export type Bookmark = {
  id: number;
  documentId: number;
  pageNumber: number;
  createdAt: string;
};

export function listBookmarks(documentId: number): Promise<Bookmark[]> {
  return invoke<Bookmark[]>("list_bookmarks", { id: documentId });
}

/** Bookmarking a page that already has one returns the existing bookmark. */
export function addBookmark(documentId: number, pageNumber: number): Promise<Bookmark> {
  return invoke<Bookmark>("add_bookmark", { id: documentId, pageNumber });
}

export function removeBookmark(bookmarkId: number): Promise<void> {
  return invoke<void>("remove_bookmark", { bookmarkId });
}
