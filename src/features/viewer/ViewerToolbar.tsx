import { useState } from "react";
import { Bookmark, ChevronLeft, ChevronRight, File, Minus, Plus, Rows3 } from "lucide-react";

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
  onGoToPage: (pageNumber: number) => void;
  onModeChange: (mode: ViewMode) => void;
  onZoomChange: (zoom: Zoom) => void;
  /** The annotation tools, shown after the title. */
  tools: React.ReactNode;
  bookmarked: boolean;
  onToggleBookmark: () => void;
};

export function ViewerToolbar({
  title,
  currentPage,
  pageCount,
  mode,
  zoom,
  percent,
  onGoToPage,
  onModeChange,
  onZoomChange,
  tools,
  bookmarked,
  onToggleBookmark,
}: Props) {
  return (
    <div className="flex items-center gap-2 border-b px-3 py-1.5">
      <span className="text-muted-foreground min-w-0 flex-1 truncate text-xs">{title}</span>
      {tools}

      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={bookmarked ? "Remove bookmark from this page" : "Bookmark this page"}
        aria-pressed={bookmarked}
        title={bookmarked ? "Remove bookmark (⌘D)" : "Bookmark this page (⌘D)"}
        onClick={onToggleBookmark}
      >
        <Bookmark className={cn(bookmarked && "fill-red-500 text-red-500")} />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Previous page"
        disabled={currentPage <= 1}
        onClick={() => onGoToPage(currentPage - 1)}
      >
        <ChevronLeft />
      </Button>
      {/* Keyed by page so the box shows the new page number whenever the page changes elsewhere. */}
      <PageNumberInput key={currentPage} currentPage={currentPage} pageCount={pageCount} onGoToPage={onGoToPage} />
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Next page"
        disabled={currentPage >= pageCount}
        onClick={() => onGoToPage(currentPage + 1)}
      >
        <ChevronRight />
      </Button>

      <div className="ml-2 flex items-center gap-0.5">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Zoom out"
          disabled={percent <= MIN_PERCENT}
          onClick={() => onZoomChange(stepZoom(percent, "out"))}
        >
          <Minus />
        </Button>
        <ZoomSelect zoom={zoom} percent={percent} onZoomChange={onZoomChange} />
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Zoom in"
          disabled={percent >= MAX_PERCENT}
          onClick={() => onZoomChange(stepZoom(percent, "in"))}
        >
          <Plus />
        </Button>
      </div>

      <div className="ml-2 flex rounded-lg border p-0.5" role="group" aria-label="Page layout">
        <ModeButton label="Single page" active={mode === "single"} onClick={() => onModeChange("single")}>
          <File />
        </ModeButton>
        <ModeButton label="Continuous scroll" active={mode === "continuous"} onClick={() => onModeChange("continuous")}>
          <Rows3 />
        </ModeButton>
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
    const clamped = Math.min(Math.max(n, 1), pageCount);
    setText(String(clamped));
    onGoToPage(clamped);
  }

  return (
    <label className="flex items-center gap-1 text-xs tabular-nums">
      <input
        aria-label="Page number"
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
      aria-label="Zoom"
      className="border-input bg-background h-7 rounded-md border px-1.5 text-xs tabular-nums"
      value={value}
      onChange={(e) => {
        const next = e.target.value;
        if (next === "fit-width" || next === "fit-page") onZoomChange({ kind: next });
        else onZoomChange({ kind: "percent", value: Number(next) });
      }}
    >
      <option value="fit-width">{zoom.kind === "fit-width" ? `Fit width (${percent}%)` : "Fit width"}</option>
      <option value="fit-page">{zoom.kind === "fit-page" ? `Fit page (${percent}%)` : "Fit page"}</option>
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
