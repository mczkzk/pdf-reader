import { ChevronsRight } from "lucide-react";

import { Button } from "@/components/ui/button";

import { ResizablePane } from "./ResizablePane";

type Props = {
  title: string;
  icon: React.ReactNode;
  /** What the column is for and its shortcut, shown when pointing at its closed strip. */
  hint: string;
  /** Where the width is remembered. */
  storageKey: string;
  defaultWidth: number;
  open: boolean;
  onToggle: () => void;
  /** Extra controls in the header, before the close button. */
  actions?: React.ReactNode;
  children: React.ReactNode;
};

/**
 * A column to the right of the page that the reader can widen. It folds to a strip at the
 * window's edge and slides open from there.
 */
export function PanelColumn({ title, icon, hint, storageKey, defaultWidth, open, onToggle, actions, children }: Props) {
  return (
    <ResizablePane
      side="right"
      storageKey={storageKey}
      label={`${title}の幅を変える`}
      minWidth={260}
      maxWidth={1000}
      defaultWidth={defaultWidth}
      open={open}
      strip={
        <button
          type="button"
          aria-label={`${title}を開く`}
          title={hint}
          className="text-muted-foreground hover:bg-sidebar-accent hover:text-foreground flex h-full w-full flex-col items-center gap-2 pt-3 text-xs [&_svg]:size-4"
          onClick={onToggle}
        >
          {icon}
          {/* Upright, so Latin letters ("AI") are not laid on their side. */}
          <span className="[text-orientation:upright] [writing-mode:vertical-rl]">{title}</span>
        </button>
      }
    >
      <header className="flex items-center gap-1.5 border-b px-2 py-1.5">
        <span className="flex items-center gap-1.5 text-sm font-semibold [&_svg]:size-4">
          {icon}
          {title}
        </span>
        <span className="flex-1" />
        {actions}
        <Button variant="ghost" size="icon-xs" aria-label={`${title}を閉じる`} title="たたむ" onClick={onToggle}>
          <ChevronsRight />
        </Button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </ResizablePane>
  );
}
