import { Eraser, Highlighter, MousePointer2, PenLine, Redo2, StickyNote, Undo2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { ColorSwatch } from "./ColorSwatch";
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

const TOOLS: { tool: Tool; name: string; hint: string; shortcut: string; icon: React.ReactNode }[] = [
  { tool: "select", name: "選択", hint: "文字を選んでコピー", shortcut: "V", icon: <MousePointer2 /> },
  { tool: "highlight", name: "マーカー", hint: "文字をなぞって色を付ける", shortcut: "H", icon: <Highlighter /> },
  { tool: "pen", name: "ペン", hint: "手書き", shortcut: "P", icon: <PenLine /> },
  { tool: "note", name: "付箋", hint: "ページをクリックして貼る", shortcut: "N", icon: <StickyNote /> },
  { tool: "eraser", name: "消しゴム", hint: "印をクリックかなぞって消す", shortcut: "E", icon: <Eraser /> },
];

// Framing a part of the page is only for asking an outside AI, so its button is in the AI
// column ("範囲を囲む"), not here: one control for one thing. Its key works everywhere.
export const TOOL_SHORTCUTS: Record<string, Tool> = {
  ...Object.fromEntries(TOOLS.map(({ tool, shortcut }) => [shortcut.toLowerCase(), tool])),
  c: "capture",
};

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
      <div className="relative flex rounded-lg border p-0.5" role="group" aria-label="道具">
        {TOOLS.map(({ tool: t, name, hint, shortcut, icon }) => (
          <Button
            key={t}
            variant="ghost"
            size="icon-xs"
            aria-label={`${name} (${hint})`}
            aria-pressed={tool === t}
            title={`${name} (${shortcut}): ${hint}`}
            className={cn(tool === t && "bg-muted text-foreground")}
            onClick={() => onToolChange(t)}
          >
            {icon}
          </Button>
        ))}
        {/* The colors hang below the tools, over the top of the page, so nothing in the toolbar
            moves or leaves a gap when switching between tools with and without colors. */}
        {isMarkingTool(tool) && (
          <div
            className="bg-background absolute top-full left-0 z-30 mt-2 flex items-center gap-1.5 rounded-lg border p-1.5 shadow-sm"
            role="group"
            aria-label="色"
          >
            {TOOL_COLORS[tool].map((c) => (
              <ColorSwatch key={c} color={c} selected={color === c} size="size-3.5" onSelect={() => onColorChange(c)} />
            ))}
          </div>
        )}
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
