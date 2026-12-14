import { LayoutGrid, Library, ListTree, NotebookPen, PanelLeftClose, Search, Sparkles } from "lucide-react";

import { ResizablePane } from "@/components/layout/ResizablePane";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type SidebarTab = "library" | "pages" | "contents" | "search" | "notes" | "ai";

type Props = {
  tab: SidebarTab;
  onTabChange: (tab: SidebarTab) => void;
  onClose: () => void;
  panels: Record<SidebarTab, React.ReactNode>;
  /** Off when no document is open: there is nothing to list, search or ask about then. */
  documentTabsEnabled: boolean;
};

const TABS: { tab: SidebarTab; label: string; shortcut?: string; icon: React.ReactNode }[] = [
  { tab: "library", label: "Library", icon: <Library /> },
  { tab: "pages", label: "Pages", icon: <LayoutGrid /> },
  { tab: "contents", label: "Contents", icon: <ListTree /> },
  { tab: "search", label: "Search", shortcut: "⌘F", icon: <Search /> },
  { tab: "notes", label: "Notes and bookmarks", icon: <NotebookPen /> },
  { tab: "ai", label: "AI", shortcut: "⌘J", icon: <Sparkles /> },
];

/**
 * The left pane: everything around the book (library, navigation, notes, AI), one tab at a time.
 * It can be closed, so the page and its translation get the whole window.
 */
export function Sidebar({ tab, onTabChange, onClose, panels, documentTabsEnabled }: Props) {
  const shown = documentTabsEnabled ? tab : "library";

  return (
    <ResizablePane
      side="left"
      storageKey="sidebar-width"
      label="Resize sidebar"
      minWidth={240}
      maxWidth={640}
      defaultWidth={300}
    >
      <div className="flex items-center border-b px-1.5 py-1.5">
        {/* Icons, so all tabs fit side by side; the name shows on hover. */}
        <div role="tablist" aria-label="Sidebar" className="flex flex-1 gap-0.5">
          {TABS.map(({ tab: t, label, shortcut, icon }) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={shown === t}
              aria-label={label}
              title={shortcut ? `${label} (${shortcut})` : label}
              disabled={t !== "library" && !documentTabsEnabled}
              onClick={() => onTabChange(t)}
              className={cn(
                "flex flex-1 items-center justify-center rounded-md py-1.5 disabled:opacity-40 [&_svg]:size-4",
                shown === t
                  ? "bg-sidebar-accent text-sidebar-accent-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {icon}
            </button>
          ))}
        </div>
        <Button variant="ghost" size="icon-xs" aria-label="Hide sidebar" title="Hide sidebar (⌘\)" onClick={onClose}>
          <PanelLeftClose />
        </Button>
      </div>
      <div role="tabpanel" aria-label={TABS.find((t) => t.tab === shown)?.label} className="flex min-h-0 flex-1 flex-col">
        {panels[shown]}
      </div>
    </ResizablePane>
  );
}
