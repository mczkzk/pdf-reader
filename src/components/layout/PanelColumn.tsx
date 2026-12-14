import { X } from "lucide-react";

import { Button } from "@/components/ui/button";

import { ResizablePane } from "./ResizablePane";

type Props = {
  title: string;
  icon: React.ReactNode;
  /** Where the width is remembered. */
  storageKey: string;
  defaultWidth: number;
  onClose: () => void;
  /** Extra controls in the header, before the close button. */
  actions?: React.ReactNode;
  children: React.ReactNode;
};

/** A column to the right of the page, with a title and a close button, that the reader can widen. */
export function PanelColumn({ title, icon, storageKey, defaultWidth, onClose, actions, children }: Props) {
  return (
    <ResizablePane
      side="right"
      storageKey={storageKey}
      label={`${title}の幅を変える`}
      minWidth={260}
      maxWidth={1000}
      defaultWidth={defaultWidth}
    >
      <header className="flex items-center gap-1.5 border-b px-2 py-1.5">
        <span className="flex items-center gap-1.5 text-sm font-semibold [&_svg]:size-4">
          {icon}
          {title}
        </span>
        <span className="flex-1" />
        {actions}
        <Button variant="ghost" size="icon-xs" aria-label={`${title}を閉じる`} title="閉じる" onClick={onClose}>
          <X />
        </Button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </ResizablePane>
  );
}
