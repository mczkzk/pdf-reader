import { useCallback, useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";

import { autoBackup } from "@/lib/api/backup";
import { readerMessage } from "@/lib/errors";

// A choice about this Mac (where its disks are), not reading data, so it is kept in the web
// view's storage and never travels with the library.
const FOLDER_KEY = "auto-backup-folder";
const LAST_KEY = "auto-backup-last";
// Also while the app stays open for days. An unchanged library is not written again.
const EVERY_MS = 30 * 60 * 1000;

export type AutoBackupState =
  | { status: "off" }
  /** `lastAt`: when a backup was last written there, as the reader's clock shows it. */
  | { status: "on"; folder: string; lastAt: string | null }
  /** The folder is not there now, typically because its disk is not connected. */
  | { status: "waiting"; folder: string; lastAt: string | null }
  | { status: "error"; folder: string; message: string };

/**
 * Keeps a copy of the library in a folder the reader chose once: when the app starts, and every
 * half hour while it is open. So that notes survive this Mac, the folder is best on another disk.
 */
export function useAutoBackup() {
  const [folder, setFolder] = useState(() => localStorage.getItem(FOLDER_KEY));
  const [state, setState] = useState<AutoBackupState>({ status: "off" });

  useEffect(() => {
    if (folder === null) {
      setState({ status: "off" });
      return;
    }
    let cancelled = false;
    const run = async () => {
      try {
        const now = new Date();
        // The date where the reader is (YYYY-MM-DD), so "today's backup" means their today.
        const result = await autoBackup(folder, now.toLocaleDateString("sv-SE"));
        if (cancelled) return;
        if (result.status === "written") {
          localStorage.setItem(LAST_KEY, now.toLocaleString("ja-JP", { dateStyle: "short", timeStyle: "short" }));
        }
        const lastAt = localStorage.getItem(LAST_KEY);
        setState({ status: result.status === "missing" ? "waiting" : "on", folder, lastAt });
      } catch (e) {
        if (!cancelled) setState({ status: "error", folder, message: readerMessage(e) });
      }
    };
    void run();
    const timer = window.setInterval(() => void run(), EVERY_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [folder]);

  const choose = useCallback(async () => {
    const picked = await open({ directory: true, multiple: false, title: "自動バックアップの保存先" });
    if (typeof picked !== "string") return;
    localStorage.setItem(FOLDER_KEY, picked);
    // The time of the last backup was about the folder before.
    localStorage.removeItem(LAST_KEY);
    setFolder(picked);
  }, []);

  const stop = useCallback(() => {
    localStorage.removeItem(FOLDER_KEY);
    localStorage.removeItem(LAST_KEY);
    setFolder(null);
  }, []);

  return { state, choose, stop };
}
