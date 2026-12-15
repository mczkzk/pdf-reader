import { Button } from "@/components/ui/button";

import type { AutoBackupState } from "./useAutoBackup";

type Props = {
  state: AutoBackupState;
  onChoose: () => void;
  onStop: () => void;
};

/** Where the library is copied to by itself, and whether that is working. */
export function AutoBackupRow({ state, onChoose, onStop }: Props) {
  if (state.status === "off") {
    return (
      <Button variant="ghost" size="xs" className="text-muted-foreground w-full" onClick={onChoose}>
        自動バックアップの保存先を選ぶ…
      </Button>
    );
  }
  return (
    <section aria-label="自動バックアップ" className="text-muted-foreground flex flex-col gap-0.5 px-2 text-xs">
      <p className="break-all">自動バックアップ: {state.folder}</p>
      {state.status === "on" && <p role="status">{state.lastAt ? `最後に保存: ${state.lastAt}` : "保存しています…"}</p>}
      {state.status === "waiting" && (
        <p role="status" className="text-amber-600 dark:text-amber-500">
          保存先が見つかりません。ディスクをつなぐと、30 分以内に保存します。
          {state.lastAt && ` (最後に保存: ${state.lastAt})`}
        </p>
      )}
      {state.status === "error" && (
        <p role="alert" className="text-destructive">
          保存できませんでした: {state.message}
        </p>
      )}
      <div className="flex gap-1">
        <Button variant="ghost" size="xs" className="flex-1" onClick={onChoose}>
          保存先を変える…
        </Button>
        <Button variant="ghost" size="xs" className="flex-1" onClick={onStop}>
          やめる
        </Button>
      </div>
    </section>
  );
}
