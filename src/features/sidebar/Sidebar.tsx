import { ChevronsLeft, LayoutGrid, Library, ListTree, NotebookPen, Search } from "lucide-react";

import { ResizablePane } from "@/components/layout/ResizablePane";
import { cn } from "@/lib/utils";

export type SidebarTab = "library" | "pages" | "contents" | "search" | "notes";

type Props = {
  tab: SidebarTab;
  onTabChange: (tab: SidebarTab) => void;
  panels: Record<SidebarTab, React.ReactNode>;
  /** Off when no document is open: there is nothing to list or search then. */
  documentTabsEnabled: boolean;
  open: boolean;
  /** Folds or unfolds the pane. Absent when it has to stay open. */
  onToggle?: () => void;
};

const TABS: { tab: SidebarTab; short: string; label: string; shortcut?: string; icon: React.ReactNode }[] = [
  { tab: "library", short: "本棚", label: "ライブラリ (登録した本)", icon: <Library /> },
  { tab: "pages", short: "ページ", label: "ページ一覧 (サムネイル)", icon: <LayoutGrid /> },
  { tab: "contents", short: "目次", label: "目次", icon: <ListTree /> },
  { tab: "search", short: "検索", label: "この本の中を検索", shortcut: "⌘F", icon: <Search /> },
  { tab: "notes", short: "メモ", label: "ブックマーク・マーカー・付箋の一覧", icon: <NotebookPen /> },
];

/**
 * The left pane: getting around the book (library, pages, contents, search, bookmarks and notes),
 * one tab at a time. Help for reading the page itself (translation, AI) is on the right.
 */
export function Sidebar({ tab, onTabChange, panels, documentTabsEnabled, open, onToggle }: Props) {
  const shown = documentTabsEnabled ? tab : "library";

  return (
    <ResizablePane
      side="left"
      storageKey="sidebar-width"
      label="左のパネルの幅を変える"
      minWidth={240}
      maxWidth={640}
      defaultWidth={300}
      open={open}
      strip={
        // Folded, the tabs stay as a column of icons: pressing one opens the pane on that tab.
        <div className="flex flex-col items-center gap-1 pt-2">
          {TABS.map(({ tab: t, short, label, icon }) => (
            <button
              key={t}
              type="button"
              aria-label={`${short}を開く`}
              title={label}
              className={cn(
                "hover:bg-sidebar-accent hover:text-foreground rounded-md p-1.5 [&_svg]:size-4",
                shown === t ? "text-foreground" : "text-muted-foreground",
              )}
              onClick={() => {
                onTabChange(t);
                onToggle?.();
              }}
            >
              {icon}
            </button>
          ))}
        </div>
      }
    >
      <div className="flex items-center border-b px-1.5 py-1.5">
        {/* An icon with a short name, so all tabs fit side by side; the full name shows on hover. */}
        <div role="tablist" aria-label="左のパネル" className="flex flex-1 gap-0.5">
          {TABS.map(({ tab: t, short, label, shortcut, icon }) => (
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
                "flex flex-1 flex-col items-center justify-center gap-0.5 rounded-md py-1 text-[10px] disabled:opacity-40 [&_svg]:size-4",
                shown === t
                  ? "bg-sidebar-accent text-sidebar-accent-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {icon}
              {short}
            </button>
          ))}
        </div>
        {onToggle && (
          <button
            type="button"
            aria-label="左のパネルを閉じる"
            title="たたむ (⌘\\)"
            className="text-muted-foreground hover:text-foreground ml-1 rounded-md p-1 [&_svg]:size-4"
            onClick={onToggle}
          >
            <ChevronsLeft />
          </button>
        )}
      </div>
      <div role="tabpanel" aria-label={TABS.find((t) => t.tab === shown)?.label} className="flex min-h-0 flex-1 flex-col">
        {panels[shown]}
      </div>
    </ResizablePane>
  );
}
