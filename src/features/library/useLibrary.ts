import { confirm, open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useState } from "react";

import {
  addDocument,
  listDocuments,
  relinkDocument,
  removeDocument,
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
      setError(String(e));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /** Returns the last added document, or null if the user canceled. */
  const addFromDialog = useCallback(async (): Promise<DocumentEntry | null> => {
    const selected = await open({
      multiple: true,
      directory: false,
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    });
    if (selected === null || selected.length === 0) return null;

    let lastAdded: DocumentEntry | null = null;
    const failures: string[] = [];
    // One by one, so a single broken file does not stop the rest from being added.
    for (const path of selected) {
      try {
        lastAdded = await addDocument(path);
      } catch (e) {
        failures.push(String(e));
      }
    }
    await refresh();
    if (failures.length > 0) setError(failures.join("\n"));
    return lastAdded;
  }, [refresh]);

  /** Returns the updated entry, or null if the user canceled or it failed. */
  const relinkFromDialog = useCallback(async (doc: DocumentEntry): Promise<DocumentEntry | null> => {
    const path = await open({
      multiple: false,
      directory: false,
      title: `Locate “${doc.title}”`,
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    });
    if (path === null) return null;
    try {
      const updated = await relinkDocument(doc.id, path);
      setDocuments((current) => current.map((d) => (d.id === updated.id ? updated : d)));
      return updated;
    } catch (e) {
      setError(String(e));
      return null;
    }
  }, []);

  /** Asks first. Returns true if the entry was removed. */
  const removeWithConfirm = useCallback(async (doc: DocumentEntry): Promise<boolean> => {
    const ok = await confirm(
      `The PDF file stays on your disk, but its highlights, notes, drawings and reading position will be deleted.`,
      { title: `Remove “${doc.title}” from the library?`, kind: "warning", okLabel: "Remove" },
    );
    if (!ok) return false;
    try {
      await removeDocument(doc.id);
      setDocuments((current) => current.filter((d) => d.id !== doc.id));
      return true;
    } catch (e) {
      setError(String(e));
      return false;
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
    relinkFromDialog,
    removeWithConfirm,
    replaceDocument,
    markRead,
    dismissError: () => setError(null),
  };
}

/** The same order as `documents::list` in src-tauri: recently read first, then newest added. */
function sortLikeLibrary(documents: DocumentEntry[]): DocumentEntry[] {
  return [...documents].sort((a, b) => {
    if ((a.lastReadAt === null) !== (b.lastReadAt === null)) return a.lastReadAt === null ? 1 : -1;
    if (a.lastReadAt !== b.lastReadAt) return (b.lastReadAt ?? "").localeCompare(a.lastReadAt ?? "");
    if (a.createdAt !== b.createdAt) return b.createdAt.localeCompare(a.createdAt);
    return b.id - a.id;
  });
}
