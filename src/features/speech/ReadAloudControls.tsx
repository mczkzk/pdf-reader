import { Pause, Play, SkipBack, SkipForward, Speech, Volume2, X } from "lucide-react";

import { Button } from "@/components/ui/button";

import { RATES, type ReadAloud } from "./useReadAloud";

/**
 * The one button in the toolbar: starts the reading, and stops it. It keeps its size either
 * way, so nothing else in the toolbar moves when the reading starts.
 */
export function ReadAloudButton({ readAloud }: { readAloud: Pick<ReadAloud, "status" | "error" | "start" | "stop"> }) {
  const { status, error } = readAloud;
  const active = status !== "idle";
  return (
    // A talking head with the word beside it: a loudspeaker alone reads as "sound on or off".
    <Button
      variant={active ? "secondary" : "ghost"}
      size="sm"
      aria-label={active ? "読み上げをやめる" : "読み上げる"}
      aria-pressed={active}
      title={
        active
          ? "読み上げをやめる"
          : (error ?? "画面に見えている所から読み上げる (文字を選んでいれば、その部分だけ)。読み上げ中は、文をクリックするとそこから読みます")
      }
      className={error && !active ? "text-destructive" : undefined}
      onClick={active ? readAloud.stop : readAloud.start}
    >
      <Speech />
      {/* The word gives way in a narrow toolbar, like the book's title there, before any
          group of buttons has to move to a second row. */}
      <span className="hidden @min-[60rem]:inline">読み上げ</span>
    </Button>
  );
}

/**
 * What is needed while something is read: a bar that floats at the top of the pages, right
 * under the toolbar, only for as long as the reading lasts. In the toolbar these pushed the
 * other buttons onto a second row whenever the reading started. At the top and not at the
 * bottom, because that is where the eyes are: books leave room at the foot of a page, and the
 * translation beside it starts at the top too.
 */
export function ReadAloudPlayer({
  readAloud,
}: {
  readAloud: Pick<ReadAloud, "status" | "rate" | "volume" | "pause" | "resume" | "skip" | "setRate" | "setVolume" | "stop">;
}) {
  const { status, rate, volume } = readAloud;
  if (status === "idle") return null;
  return (
    <div
      role="group"
      aria-label="読み上げ"
      className="bg-popover text-popover-foreground absolute top-2 right-5 flex items-center gap-0.5 rounded-full border px-2 py-1 shadow-lg"
    >
      <Button variant="ghost" size="icon-sm" aria-label="前の文" title="前の文" onClick={() => readAloud.skip(-1)}>
        <SkipBack />
      </Button>
      {status === "speaking" ? (
        <Button variant="ghost" size="icon-sm" aria-label="読み上げを一時停止" title="一時停止" onClick={readAloud.pause}>
          <Pause />
        </Button>
      ) : (
        <Button variant="ghost" size="icon-sm" aria-label="読み上げを続ける" title="続きを読む" onClick={readAloud.resume}>
          <Play />
        </Button>
      )}
      <Button variant="ghost" size="icon-sm" aria-label="次の文" title="次の文" onClick={() => readAloud.skip(1)}>
        <SkipForward />
      </Button>
      <select
        aria-label="読み上げの速さ"
        title="読み上げの速さ"
        className="border-input bg-background h-7 rounded-md border px-1 text-xs tabular-nums"
        value={rate}
        onChange={(e) => readAloud.setRate(Number(e.target.value))}
      >
        {RATES.map((r) => (
          <option key={r} value={r}>
            {r} 倍
          </option>
        ))}
      </select>
      <label className="text-muted-foreground flex items-center gap-1 px-1" title="読み上げの音量">
        <Volume2 className="size-4" />
        <input
          type="range"
          aria-label="読み上げの音量"
          min={0.1}
          max={1}
          step={0.1}
          className="w-16"
          value={volume}
          onChange={(e) => readAloud.setVolume(Number(e.target.value))}
        />
      </label>
      <Button variant="ghost" size="icon-sm" aria-label="読み上げを閉じる" title="読み上げをやめる" onClick={readAloud.stop}>
        <X />
      </Button>
    </div>
  );
}
