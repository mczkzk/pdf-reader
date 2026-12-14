import { useCallback, useState } from "react";
import { confirm, open, save } from "@tauri-apps/plugin-dialog";

import { exportBackup, importBackup } from "@/lib/api/backup";
import { readerMessage } from "@/lib/errors";

const FILTERS = [{ name: "ライブラリのバックアップ", extensions: ["db"] }];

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
      setMessage({ tone: "info", text: `${path} に書き出しました。PDF ファイル自体は含まれません。` });
    } catch (e) {
      setMessage({ tone: "error", text: `書き出せませんでした: ${readerMessage(e)}` });
    }
  }, []);

  const restore = useCallback(async () => {
    const path = await open({ multiple: false, directory: false, filters: FILTERS });
    if (path === null) return;
    const ok = await confirm(
      "今のライブラリ (登録した本・読書位置・注釈・翻訳など) が、バックアップの内容に置き換わります。" +
        "今のライブラリは別に残すので、元に戻せます。",
      { title: "このバックアップから戻しますか？", kind: "warning", okLabel: "戻す" },
    );
    if (!ok) return;
    // Close the open book first and let that finish, so its last reading position is saved
    // before the data is swapped, not into the restored library afterwards.
    beforeRestore();
    await new Promise((resolve) => window.setTimeout(resolve, 100));
    try {
      const previous = await importBackup(path);
      setMessage({ tone: "info", text: `戻しました。それまでのライブラリは ${previous} に残してあります。` });
    } catch (e) {
      setMessage({ tone: "error", text: `戻せませんでした: ${readerMessage(e)}` });
    } finally {
      afterRestore();
    }
  }, [beforeRestore, afterRestore]);

  return { backUp, restore, message, dismissMessage: () => setMessage(null) };
}
