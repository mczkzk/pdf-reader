import { CircleCheck, Hourglass, Loader2, Pause, Play, WifiOff } from "lucide-react";
import { Popover } from "radix-ui";

import { Button } from "@/components/ui/button";

import type { WorkerProgress } from "./useBookWorker";

/**
 * How far the translation of the book has come in the background, with details and pause. It
 * sits in the translation column, so it is about translation alone: how the chapter summaries
 * are coming along is said where they are read, in the table of contents.
 */
export function WorkerStatus({ progress, onPausedChange }: { progress: WorkerProgress; onPausedChange: (paused: boolean) => void }) {
  const { translates, translatedPages, pageCount, summarizedChapters, chapterCount, working, paused, offline } = progress;
  // Nothing to say for a Japanese book: it is not translated.
  if (pageCount === 0 || !translates) return null;
  const finished = translatedPages >= pageCount;
  const percent = Math.floor((translatedPages / pageCount) * 100);
  // The one worker writes the summaries first, so the translation can stand still meanwhile.
  const summariesLeft = chapterCount - summarizedChapters;

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button variant="ghost" size="xs" className="text-muted-foreground tabular-nums" title="この本の翻訳の進み具合">
          {offline ? (
            <WifiOff />
          ) : finished ? (
            <CircleCheck />
          ) : paused ? (
            <Pause />
          ) : working ? (
            <Loader2 className="animate-spin" />
          ) : (
            // Waiting its turn, not paused.
            <Hourglass />
          )}
          {/* In words when paused: the two bars alone read as a button that would pause. */}
          {finished ? "翻訳完了" : paused ? `停止中 ${percent}%` : `${percent}%`}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={6}
          className="bg-popover text-popover-foreground z-50 flex w-72 flex-col gap-2 rounded-md border p-3 text-xs shadow-lg"
        >
          <p className="text-sm font-medium">この本の翻訳 (この Mac の AI で)</p>
          <p className="tabular-nums">
            {translatedPages} / {pageCount} ページ
          </p>
          {/* Not while paused: "writing summaries" next to "paused" reads as both at once. */}
          {!finished && !paused && summariesLeft > 0 && (
            <p className="text-muted-foreground">先に章の要約を作っています (残り {summariesLeft} 章。目次タブで読めます)。</p>
          )}
          <p className="text-muted-foreground">
            {offline
              ? "Ollama が動いていません。起動すると続きから再開します。"
              : finished
                ? "全ページを翻訳しました。"
                : paused
                  ? "一時停止中 (章の要約も止まります)。開いているページの翻訳だけは続きます。"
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
