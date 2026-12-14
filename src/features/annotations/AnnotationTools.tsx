import { Eraser, Highlighter, MousePointer2, PenLine, Redo2, StickyNote, Undo2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { isMarkingTool, TOOL_COLORS, type Tool } from "./tools";

type Props = {
  tool: Tool;
  color: string;
  canUndo: boolean;
  canRedo: boolean;
  onToolChange: (tool: Tool) => void;
  onColorChange: (color: string) => void;
  onUndo: () => void;
  onRedo: () => void;
};

const TOOLS: { tool: Tool; label: string; shortcut: string; icon: React.ReactNode }[] = [
  { tool: "select", label: "選択 (文字を選んでコピー)", shortcut: "V", icon: <MousePointer2 /> },
  { tool: "highlight", label: "マーカー (文字をなぞって色を付ける)", shortcut: "H", icon: <Highlighter /> },
  { tool: "pen", label: "ペン (手書き)", shortcut: "P", icon: <PenLine /> },
  { tool: "note", label: "付箋 (ページをクリックして貼る)", shortcut: "N", icon: <StickyNote /> },
  { tool: "eraser", label: "消しゴム (印をクリックかなぞって消す)", shortcut: "E", icon: <Eraser /> },
];

export const TOOL_SHORTCUTS: Record<string, Tool> = Object.fromEntries(
  TOOLS.map(({ tool, shortcut }) => [shortcut.toLowerCase(), tool]),
);

export function AnnotationTools({
  tool,
  color,
  canUndo,
  canRedo,
  onToolChange,
  onColorChange,
  onUndo,
  onRedo,
}: Props) {
  return (
    <div className="flex items-center gap-1">
      <div className="flex rounded-lg border p-0.5" role="group" aria-label="道具">
        {TOOLS.map(({ tool: t, label, shortcut, icon }) => (
          <Button
            key={t}
            variant="ghost"
            size="icon-xs"
            aria-label={label}
            aria-pressed={tool === t}
            title={`${label} (${shortcut})`}
            className={cn(tool === t && "bg-muted text-foreground")}
            onClick={() => onToolChange(t)}
          >
            {icon}
          </Button>
        ))}
      </div>

      {/* Always takes its place, only hidden for tools without colors, so the buttons around it
          never shift when switching tools. */}
      <div
        className={cn("flex items-center gap-1 px-0.5", !isMarkingTool(tool) && "invisible")}
        role="group"
        aria-label="色"
        aria-hidden={!isMarkingTool(tool)}
      >
        {(isMarkingTool(tool) ? TOOL_COLORS[tool] : TOOL_COLORS.pen).map((c) => (
          <button
            key={c}
            type="button"
            aria-label={`色 ${c}`}
            aria-pressed={color === c}
            className={cn(
              "size-3.5 rounded-full ring-offset-1 ring-offset-background",
              color === c ? "ring-foreground ring-2" : "ring-1 ring-black/20",
            )}
            style={{ background: c }}
            tabIndex={isMarkingTool(tool) ? undefined : -1}
            onClick={() => onColorChange(c)}
          />
        ))}
      </div>

      <Button variant="ghost" size="icon-xs" aria-label="取り消す" title="取り消す (⌘Z)" disabled={!canUndo} onClick={onUndo}>
        <Undo2 />
      </Button>
      <Button variant="ghost" size="icon-xs" aria-label="やり直す" title="やり直す (⇧⌘Z)" disabled={!canRedo} onClick={onRedo}>
        <Redo2 />
      </Button>
    </div>
  );
}
