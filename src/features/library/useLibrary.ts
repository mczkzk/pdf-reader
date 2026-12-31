import { confirm, open } from "@tauri-apps/plugin-dialog";
import { readerMessage } from "@/lib/errors";
import { openKindleWindow } from "@/lib/api/kindle";
import { useCallback, useEffect, useState } from "react";

import {
  addDocument,
  listDocuments,
  compareDocumentFile,
  relinkDocument,
  removeDocument,
  sortLikeLibrary,
  type DocumentEntry,
} from "@/lib/api/documents";

export function useLibrary() {
  const [documents, setDocuments] = useState<DocumentEntry[]>([]);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setDocuments(await listDocuments());
      setError(null);
    } catch (e) {
      setError(readerMessage(e));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /** Adds files by path. Returns the last one added, or null if none could be. */
  const addPaths = useCallback(async (paths: string[]): Promise<DocumentEntry | null> => {
    let lastAdded: DocumentEntry | null = null;
    const failures: string[] = [];
    // One by one, so a single broken file does not stop the rest from being added.
    for (const path of paths) {
      try {
        lastAdded = await addDocument(path);
      } catch (e) {
        failures.push(readerMessage(e));
      }
    }
    await refresh();
    if (failures.length > 0) setError(failures.join("\n"));
    return lastAdded;
  }, [refresh]);

  /** Returns the last added document, or null if the user canceled. */
  const addFromDialog = useCallback(async (): Promise<DocumentEntry | null> => {
    const selected = await open({
      multiple: true,
      directory: false,
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    });
    if (selected === null || selected.length === 0) return null;
    return addPaths(selected);
  }, [addPaths]);

  /** Returns the updated entry, or null if the user canceled or it failed. */
  const relinkFromDialog = useCallback(async (doc: DocumentEntry): Promise<DocumentEntry | null> => {
    const path = await open({
      multiple: false,
      directory: false,
      title: `「${doc.title}」のファイルを選ぶ`,
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    });
    if (path === null) return null;
    try {
      // Everything saved about the book is tied to its pages. A different PDF would get this
      // book's notes and translations on the wrong pages, so that is asked about first.
      const match = await compareDocumentFile(doc.id, path);
      if (match !== "same") {
        const ok = await confirm(
          (match === "different"
            ? "選んだファイルは、この本を登録したときの PDF と中身が違います。"
            : // An older entry whose own file is gone: there is nothing to compare with.
              "選んだファイルが、この本を登録したときの PDF と同じかどうかを確かめられません。") +
            "別の本や別の版だと、マーカー・付箋・翻訳などがずれたページに付きます。",
          { title: `「${doc.title}」をこのファイルに付け替えますか？`, kind: "warning", okLabel: "付け替える" },
        );
        if (!ok) return null;
      }
      const updated = await relinkDocument(doc.id, path);
      replaceDocument(updated);
      return updated;
    } catch (e) {
      setError(readerMessage(e));
      return null;
    }
  }, []);

  /** Asks first. Returns true if the entry was removed. */
  const removeWithConfirm = useCallback(async (doc: DocumentEntry): Promise<boolean> => {
    const ok = await confirm(
      `PDF ファイル自体はディスクに残りますが、マーカー・付箋・手書き・ブックマーク・翻訳・要約・読書位置は削除されます。`,
      { title: `「${doc.title}」を本棚から削除しますか？`, kind: "warning", okLabel: "削除" },
    );
    if (!ok) return false;
    try {
      await removeDocument(doc.id);
      setDocuments((current) => current.filter((d) => d.id !== doc.id));
      return true;
    } catch (e) {
      setError(readerMessage(e));
      return false;
    }
  }, []);

  const openKindle = useCallback(async () => {
    try {
      await openKindleWindow();
    } catch (e) {
      setError(readerMessage(e));
    }
  }, []);

  /** Moves a book to where its new "last read" time puts it, without asking the database again. */
  const markRead = useCallback((id: number, lastReadAt: string | null) => {
    setDocuments((current) =>
      sortLikeLibrary(current.map((doc) => (doc.id === id ? { ...doc, lastReadAt } : doc))),
    );
  }, []);

  const replaceDocument = useCallback((updated: DocumentEntry) => {
    setDocuments((current) => current.map((doc) => (doc.id === updated.id ? updated : doc)));
  }, []);

  return {
    documents,
    error,
    refresh,
    addFromDialog,
    addPaths,
    relinkFromDialog,
    removeWithConfirm,
    openKindle,
    replaceDocument,
    markRead,
    dismissError: () => setError(null),
  };
}
