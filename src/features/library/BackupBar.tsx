import { Ellipsis, ShieldAlert, ShieldCheck, ShieldOff } from "lucide-react";
import { DropdownMenu } from "radix-ui";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { MenuItem } from "./LibraryPanel";
import type { AutoBackupState } from "./useAutoBackup";

type Props = {
  auto: AutoBackupState;
  onChooseFolder: () => void;
  onStopAuto: () => void;
  onBackUp: () => void;
  onRestore: () => void;
};

/**
 * One line at the bottom of the library: whether the library is being backed up by itself, and
 * a menu with everything else about backups. What is rarely needed stays out of sight.
 */
export function BackupBar({ auto, onChooseFolder, onStopAuto, onBackUp, onRestore }: Props) {
  const on = auto.status !== "off";
  return (
    <section aria-label="バックアップ" className="flex items-center gap-2 px-1.5">
      <Status auto={auto} onChooseFolder={onChooseFolder} />
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <Button variant="ghost" size="icon-xs" aria-label="バックアップの操作" title="バックアップの操作" className="text-muted-foreground shrink-0">
            <Ellipsis />
          </Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            side="top"
            sideOffset={4}
            className="bg-popover text-popover-foreground z-50 min-w-52 rounded-md border p-1 text-sm shadow-md"
          >
            <MenuItem onSelect={onChooseFolder}>{on ? "自動バックアップの保存先を変える…" : "自動バックアップの保存先を選ぶ…"}</MenuItem>
            {on && <MenuItem onSelect={onStopAuto}>自動バックアップをやめる</MenuItem>}
            <DropdownMenu.Separator className="bg-border my-1 h-px" />
            <MenuItem onSelect={onBackUp}>今すぐファイルに書き出す…</MenuItem>
            <MenuItem onSelect={onRestore}>バックアップから戻す…</MenuItem>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </section>
  );
}

function Status({ auto, onChooseFolder }: { auto: AutoBackupState; onChooseFolder: () => void }) {
  if (auto.status === "off") {
    return (
      <button
        type="button"
        className="text-muted-foreground hover:text-foreground flex min-w-0 flex-1 items-center gap-2 rounded-md py-1 text-left text-xs"
        onClick={onChooseFolder}
      >
        <ShieldOff className="size-4 shrink-0" />
        <span className="truncate">自動バックアップを始める…</span>
      </button>
    );
  }
  const look = {
    on: { icon: ShieldCheck, tone: "text-emerald-600 dark:text-emerald-500" },
    waiting: { icon: ShieldAlert, tone: "text-amber-600 dark:text-amber-500" },
    error: { icon: ShieldAlert, tone: "text-destructive" },
  }[auto.status];
  const last = auto.status !== "error" && auto.lastAt ? when(auto.lastAt) : null;
  // The time the reader cares about: up to when their work is known to be in the backup.
  const checked = auto.status === "on" && auto.checkedAt ? when(auto.checkedAt) : null;
  const about =
    checked && last && checked !== last
      ? `${auto.folder}\nファイルを書いたのは${last}。それからデータに変更がないので、書き直していません。`
      : auto.folder;
  return (
    // The whole path is long; the folder's own name is enough to recognize it, the rest on hover.
    <div className="flex min-w-0 flex-1 items-center gap-2 py-1 text-xs" title={about}>
      <look.icon className={cn("size-4 shrink-0", look.tone)} />
      <div className="min-w-0 flex-1">
        <p role={auto.status === "error" ? "alert" : "status"} className={cn("truncate", auto.status !== "on" && look.tone)}>
          {auto.status === "on" &&
            (checked ? `自動バックアップ済み (${checked} 確認)` : last ? `自動バックアップ済み (${last})` : "自動バックアップ: オン")}
          {auto.status === "waiting" && "保存先が見つかりません"}
          {auto.status === "error" && `保存できませんでした: ${auto.message}`}
        </p>
        <p className="text-muted-foreground truncate">
          {auto.status === "waiting" ? `ディスクをつなぐと保存します${last ? ` (前回 ${last})` : ""}` : folderName(auto.folder)}
        </p>
      </div>
    </div>
  );
}

function folderName(path: string): string {
  return path.split("/").filter(Boolean).pop() ?? path;
}

/** "今日 14:24", or with the date when it was another day. */
function when(iso: string): string {
  const at = new Date(iso);
  const time = at.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" });
  const today = at.toDateString() === new Date().toDateString();
  return today ? `今日 ${time}` : `${at.getMonth() + 1}/${at.getDate()} ${time}`;
}
