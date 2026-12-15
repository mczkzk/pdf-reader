import { Pause, Play, SkipBack, SkipForward, Speech, Square, Volume2 } from "lucide-react";

import { Button } from "@/components/ui/button";

import { RATES, type ReadAloud } from "./useReadAloud";

/**
 * The buttons for reading aloud, in the toolbar. One button while nothing is read; the rest
 * appear only while something is, so the toolbar stays short.
 */
export function ReadAloudControls({ readAloud }: { readAloud: ReadAloud }) {
  const { status, rate, volume, error } = readAloud;
  if (status === "idle") {
    return (
      // A talking head with the word beside it: a loudspeaker alone reads as "sound on or off".
      <Button
        variant="ghost"
        size="sm"
        aria-label="読み上げる"
        title={error ?? "画面に見えている所から読み上げる (文字を選んでいれば、その部分だけ)。読み上げ中は、文をクリックするとそこから読みます"}
        className={error ? "text-destructive" : undefined}
        onClick={readAloud.start}
      >
        <Speech />
        読み上げ
      </Button>
    );
  }
  return (
    <div className="bg-accent/60 flex items-center gap-0.5 rounded-lg px-0.5" role="group" aria-label="読み上げ">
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
      <Button variant="ghost" size="icon-sm" aria-label="読み上げをやめる" title="読み上げをやめる" onClick={readAloud.stop}>
        <Square />
      </Button>
    </div>
  );
}
