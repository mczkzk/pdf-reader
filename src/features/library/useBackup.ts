import { useCallback, useState } from "react";
import { confirm, open, save } from "@tauri-apps/plugin-dialog";

import { exportBackup, importBackup } from "@/lib/api/backup";

const FILTERS = [{ name: "Library backup", extensions: ["db"] }];

/** Back up and restore the whole library through the system file dialogs. */
export function useBackup({
  beforeRestore,
  afterRestore,
}: {
  /** Closes the open book. Its last reading position is saved as it closes. */
  beforeRestore: () => void;
  afterRestore: () => void;
}) {
  const [message, setMessage] = useState<{ tone: "info" | "error"; text: string } | null>(null);

  const backUp = useCallback(async () => {
    const today = new Date().toLocaleDateString("sv-SE"); // YYYY-MM-DD in local time
    const path = await save({ defaultPath: `pdf-reader-backup-${today}.db`, filters: FILTERS });
    if (path === null) return;
    try {
      await exportBackup(path);
      setMessage({ tone: "info", text: `Backed up to ${path}. The PDF files themselves are not included.` });
    } catch (e) {
      setMessage({ tone: "error", text: `Could not back up: ${String(e)}` });
    }
  }, []);

  const restore = useCallback(async () => {
    const path = await open({ multiple: false, directory: false, filters: FILTERS });
    if (path === null) return;
    const ok = await confirm(
      "Everything in the library now (entries, reading positions, highlights, notes, drawings) is replaced " +
        "by the backup. A copy of the current library is kept, so this can be undone.",
      { title: "Restore from this backup?", kind: "warning", okLabel: "Restore" },
    );
    if (!ok) return;
    // Close the open book first and let that finish, so its last reading position is saved
    // before the data is swapped, not into the restored library afterwards.
    beforeRestore();
    await new Promise((resolve) => window.setTimeout(resolve, 100));
    try {
      const previous = await importBackup(path);
      setMessage({ tone: "info", text: `Restored. The library from before is kept at ${previous}.` });
    } catch (e) {
      setMessage({ tone: "error", text: `Could not restore: ${String(e)}` });
    } finally {
      afterRestore();
    }
  }, [beforeRestore, afterRestore]);

  return { backUp, restore, message, dismissMessage: () => setMessage(null) };
}
