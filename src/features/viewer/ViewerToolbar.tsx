import { useState } from "react";
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  RectangleVertical,
  Rows3,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { MAX_PERCENT, MIN_PERCENT, PRESET_PERCENTS, stepZoom, type Zoom } from "./zoom";

export type ViewMode = "single" | "continuous";

type Props = {
  title: string;
  currentPage: number;
  pageCount: number;
  mode: ViewMode;
  zoom: Zoom;
  /** The zoom actually on screen, also when a "fit" choice is selected. */
  percent: number;
  /** To a page the reader names: a jump, which can be gone back from. */
  onGoToPage: (pageNumber: number) => void;
  /** To the next or previous page, as reading does. */
  onTurnToPage: (pageNumber: number) => void;
  onModeChange: (mode: ViewMode) => void;
  onZoomChange: (zoom: Zoom) => void;
  /** The annotation tools. */
  tools: React.ReactNode;
  /** The buttons for reading the page aloud. */
  readAloud: React.ReactNode;
  bookmarked: boolean;
  onToggleBookmark: () => void;
};

// Only what acts on the page. The columns beside it open and close from their own edges.
export function ViewerToolbar({
  title,
  currentPage,
  pageCount,
  mode,
  zoom,
  percent,
  onGoToPage,
  onTurnToPage,
  onModeChange,
  onZoomChange,
  tools,
  readAloud,
  bookmarked,
  onToggleBookmark,
}: Props) {
  return (
    // The title gives way first when the window is narrow. If even that is not enough, whole
    // groups move to a second row, never single buttons.
    <div className="@container flex flex-wrap items-center justify-end gap-x-3 gap-y-1 border-b px-2 py-1.5">
      {/* Gone altogether in a narrow toolbar: left empty it would still take a gap's width,
          which was just enough to push the last group to a second row. */}
      <span className="text-muted-foreground hidden min-w-0 flex-1 truncate text-xs @min-[60rem]:block">{title}</span>

      <div className="flex shrink-0 items-center">{tools}</div>

      <div className="flex shrink-0 items-center gap-0.5">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={bookmarked ? "このページのブックマークを外す" : "このページをブックマーク"}
          aria-pressed={bookmarked}
          title={bookmarked ? "ブックマークを外す (⌘D)" : "このページをブックマーク (⌘D)"}
          onClick={onToggleBookmark}
        >
          <Bookmark className={cn(bookmarked && "fill-red-500 text-red-500")} />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="前のページ"
          title="前のページ (←)"
          disabled={currentPage <= 1}
          onClick={() => onTurnToPage(currentPage - 1)}
        >
          <ChevronLeft />
        </Button>
        {/* Keyed by page so the box shows the new page number whenever the page changes elsewhere. */}
        <PageNumberInput key={currentPage} currentPage={currentPage} pageCount={pageCount} onGoToPage={onGoToPage} />
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="次のページ"
          title="次のページ (→)"
          disabled={currentPage >= pageCount}
          onClick={() => onTurnToPage(currentPage + 1)}
        >
          <ChevronRight />
        </Button>
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="縮小"
          title="縮小 (⌘-)"
          disabled={percent <= MIN_PERCENT}
          onClick={() => onZoomChange(stepZoom(percent, "out"))}
        >
          <Minus />
        </Button>
        <ZoomSelect zoom={zoom} percent={percent} onZoomChange={onZoomChange} />
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="拡大"
          title="拡大 (⌘+)"
          disabled={percent >= MAX_PERCENT}
          onClick={() => onZoomChange(stepZoom(percent, "in"))}
        >
          <Plus />
        </Button>
      </div>

      {/* One group, so that in a narrow toolbar these go to the second row together, and not
          the page arrangement alone. */}
      <div className="flex shrink-0 items-center gap-3">
        {readAloud}
        <div className="flex rounded-lg border p-0.5" role="group" aria-label="ページの並べ方">
          <ModeButton label="1 ページずつ" active={mode === "single"} onClick={() => onModeChange("single")}>
            {/* Not the sheet with a folded corner: that is the sticky note two groups to the left. */}
            <RectangleVertical />
          </ModeButton>
          <ModeButton label="縦に続けて" active={mode === "continuous"} onClick={() => onModeChange("continuous")}>
            <Rows3 />
          </ModeButton>
        </div>
      </div>
    </div>
  );
}

function PageNumberInput({
  currentPage,
  pageCount,
  onGoToPage,
}: Pick<Props, "currentPage" | "pageCount" | "onGoToPage">) {
  const [text, setText] = useState(String(currentPage));

  function commit() {
    const n = Number.parseInt(text, 10);
    if (Number.isNaN(n)) {
      setText(String(currentPage));
      return;
    }
    // Out-of-range numbers are brought into range by the viewer; the box then shows the page reached.
    onGoToPage(n);
    setText(String(currentPage));
  }

  return (
    <label className="flex shrink-0 items-center gap-1 text-xs whitespace-nowrap tabular-nums">
      <input
        aria-label="ページ番号"
        inputMode="numeric"
        className="border-input bg-background h-7 w-12 rounded-md border px-1.5 text-center"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onFocus={(e) => e.target.select()}
        // Only Enter jumps. Leaving the box any other way puts the current page back.
        onBlur={() => setText(String(currentPage))}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") e.currentTarget.blur();
        }}
      />
      <span className="text-muted-foreground">/ {pageCount}</span>
    </label>
  );
}

function ZoomSelect({ zoom, percent, onZoomChange }: Pick<Props, "zoom" | "percent" | "onZoomChange">) {
  const value = zoom.kind === "percent" ? String(zoom.value) : zoom.kind;
  // A zoom reached with + and - may not be one of the presets, but the box still has to show it.
  const percents =
    zoom.kind === "percent" && !PRESET_PERCENTS.includes(zoom.value)
      ? [...PRESET_PERCENTS, zoom.value].sort((a, b) => a - b)
      : PRESET_PERCENTS;

  return (
    <select
      aria-label="表示の大きさ"
      className="border-input bg-background h-7 rounded-md border px-1.5 text-xs tabular-nums"
      value={value}
      onChange={(e) => {
        const next = e.target.value;
        if (next === "fit-width" || next === "fit-page") onZoomChange({ kind: next });
        else onZoomChange({ kind: "percent", value: Number(next) });
      }}
    >
      <option value="fit-width">{zoom.kind === "fit-width" ? `幅に合わせる (${percent}%)` : "幅に合わせる"}</option>
      <option value="fit-page">{zoom.kind === "fit-page" ? `ページ全体 (${percent}%)` : "ページ全体"}</option>
      {percents.map((p) => (
        <option key={p} value={String(p)}>
          {p}%
        </option>
      ))}
    </select>
  );
}

function ModeButton({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label={label}
      aria-pressed={active}
      title={label}
      className={cn(active && "bg-muted text-foreground")}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}
