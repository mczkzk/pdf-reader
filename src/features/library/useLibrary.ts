import { open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useState } from "react";

import { addDocument, listDocuments, type DocumentEntry } from "@/lib/api/documents";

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

  const replaceDocument = useCallback((updated: DocumentEntry) => {
    setDocuments((current) => current.map((doc) => (doc.id === updated.id ? updated : doc)));
  }, []);

  return { documents, error, addFromDialog, replaceDocument, dismissError: () => setError(null) };
}
