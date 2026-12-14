import { useCallback, useEffect, useMemo, useState } from "react";

import { addBookmark, listBookmarks, removeBookmark, type Bookmark } from "@/lib/api/bookmarks";
import { readerMessage } from "@/lib/errors";

/** `documentId` is `null` while no document is open. */
export function useBookmarks(documentId: number | null) {
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setBookmarks([]);
    // A failure with the last book says nothing about this one.
    setError(null);
    if (documentId === null) return;
    let cancelled = false;
    listBookmarks(documentId).then(
      (list) => !cancelled && setBookmarks(list),
      (e: unknown) => !cancelled && setError(`ブックマークを読み込めませんでした: ${readerMessage(e)}`),
    );
    return () => {
      cancelled = true;
    };
  }, [documentId]);

  const pages = useMemo(() => new Set(bookmarks.map((b) => b.pageNumber)), [bookmarks]);

  const remove = useCallback(async (bookmark: Bookmark) => {
    try {
      await removeBookmark(bookmark.id);
      setBookmarks((list) => list.filter((b) => b.id !== bookmark.id));
    } catch (e) {
      setError(`ブックマークを外せませんでした: ${readerMessage(e)}`);
    }
  }, []);

  /** Adds a bookmark to the page, or removes the one it has. */
  const toggle = useCallback(
    async (pageNumber: number) => {
      if (documentId === null) return;
      const existing = bookmarks.find((b) => b.pageNumber === pageNumber);
      if (existing) {
        await remove(existing);
        return;
      }
      try {
        const added = await addBookmark(documentId, pageNumber);
        setBookmarks((list) => [...list.filter((b) => b.id !== added.id), added].sort((a, b) => a.pageNumber - b.pageNumber));
      } catch (e) {
        setError(`ブックマークを付けられませんでした: ${readerMessage(e)}`);
      }
    },
    [documentId, bookmarks, remove],
  );

  return { bookmarks, pages, toggle, remove, error, dismissError: () => setError(null) };
}
