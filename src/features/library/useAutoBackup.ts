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

/** The saved time of the last backup, if it is one (older versions kept it as shown text). */
function savedTime(): string | null {
  const saved = localStorage.getItem(LAST_KEY);
  return saved && !Number.isNaN(Date.parse(saved)) && saved.includes("T") ? saved : null;
}

export type AutoBackupState =
  | { status: "off" }
  /**
   * `lastAt`: when a backup was last written there (an ISO time), or `null` if never.
   * `checkedAt`: when the app last made sure, in this run, that the backup has everything
   * the library has. An unchanged library is not written again, so `lastAt` alone can be hours
   * old while nothing is missing, and reads as if backups had stopped.
   */
  | { status: "on"; folder: string; lastAt: string | null; checkedAt: string | null }
  /** The folder is not there now, typically because its disk is not connected. */
  | { status: "waiting"; folder: string; lastAt: string | null }
  | { status: "error"; folder: string; message: string };

/**
 * Keeps a copy of the library in a folder the reader chose once: when the app starts, and every
 * half hour while it is open. So that notes survive this Mac, the folder is best on another disk.
 */
export function useAutoBackup() {
  const [folder, setFolder] = useState(() => localStorage.getItem(FOLDER_KEY));
  // Shown as on from the first moment, with the time known from before, not as off until the
  // first backup of this run has answered.
  const [state, setState] = useState<AutoBackupState>(() =>
    folder === null ? { status: "off" } : { status: "on", folder, lastAt: savedTime(), checkedAt: null },
  );

  useEffect(() => {
    if (folder === null) {
      setState({ status: "off" });
      return;
    }
    let cancelled = false;
    const run = async () => {
      try {
        // The date where the reader is (YYYY-MM-DD), so "today's backup" means their today.
        const result = await autoBackup(folder, new Date().toLocaleDateString("sv-SE"));
        // The time shown is the backup file's own, as the Rust side read it from the disk, also
        // when nothing had to be written. It used to be noted here on "written" only, and was
        // lost when that answer went to a run nobody listened to any more (while developing,
        // React starts everything twice), so an older time stayed on screen.
        // Kept for the next start, and for while the disk is away. Not if the reader has
        // picked another folder since.
        if (result.status !== "missing" && result.savedAt > 0 && localStorage.getItem(FOLDER_KEY) === folder) {
          localStorage.setItem(LAST_KEY, new Date(result.savedAt).toISOString());
        }
        if (cancelled) return;
        const lastAt = savedTime();
        setState(
          result.status === "missing"
            ? { status: "waiting", folder, lastAt }
            : { status: "on", folder, lastAt, checkedAt: new Date().toISOString() },
        );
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
