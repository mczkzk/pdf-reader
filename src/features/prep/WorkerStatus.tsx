import { CircleCheck, Loader2, Pause, Play, WifiOff } from "lucide-react";
import { Popover } from "radix-ui";

import { Button } from "@/components/ui/button";

import type { WorkerProgress } from "./useBookWorker";

/** A small indicator of the book being prepared in the background, with details and pause. */
export function WorkerStatus({ progress, onPausedChange }: { progress: WorkerProgress; onPausedChange: (paused: boolean) => void }) {
  const { translatedPages, pageCount, summarizedChapters, chapterCount, working, paused, offline } = progress;
  if (pageCount === 0) return null;
  const finished = translatedPages >= pageCount && summarizedChapters >= chapterCount;
  const percent = Math.floor((translatedPages / pageCount) * 100);

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button variant="ghost" size="xs" className="text-muted-foreground tabular-nums" title="AI による本の準備 (翻訳と要約)">
          {offline ? (
            <WifiOff />
          ) : finished ? (
            <CircleCheck />
          ) : paused ? (
            <Pause />
          ) : working ? (
            <Loader2 className="animate-spin" />
          ) : (
            <Pause />
          )}
          {finished ? "準備完了" : `${percent}%`}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={6}
          className="bg-popover text-popover-foreground z-50 flex w-72 flex-col gap-2 rounded-md border p-3 text-xs shadow-lg"
        >
          <p className="text-sm font-medium">本の準備 (この Mac の AI で)</p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            <dt className="text-muted-foreground">章の要約</dt>
            <dd className="tabular-nums">
              {chapterCount === 0 ? "目次がないので作れません" : `${summarizedChapters} / ${chapterCount} 章`}
            </dd>
            <dt className="text-muted-foreground">翻訳</dt>
            <dd className="tabular-nums">
              {translatedPages} / {pageCount} ページ
            </dd>
          </dl>
          <p className="text-muted-foreground">
            {offline
              ? "Ollama が動いていません。起動すると続きから再開します。"
              : finished
                ? "すべて終わりました。"
                : paused
                  ? "一時停止中。開いているページの翻訳だけは続きます。"
                  : (working ?? "待機中")}
          </p>
          <p className="text-muted-foreground leading-relaxed">
            アプリを開いている間だけ進み、次に開いたときは続きから進めます。AI との会話中は会話を優先します。動いている間は GPU を使うので、電池が気になるときは止めてください。
          </p>
          {!finished && (
            <Button size="xs" variant="outline" className="self-start" onClick={() => onPausedChange(!paused)}>
              {paused ? <Play /> : <Pause />}
              {paused ? "再開する" : "一時停止する"}
            </Button>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
