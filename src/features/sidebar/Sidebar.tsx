import { LayoutGrid, Library, ListTree, NotebookPen, Search } from "lucide-react";

import { ResizablePane } from "@/components/layout/ResizablePane";
import { cn } from "@/lib/utils";

export type SidebarTab = "library" | "pages" | "contents" | "search" | "notes";

type Props = {
  tab: SidebarTab;
  onTabChange: (tab: SidebarTab) => void;
  panels: Record<SidebarTab, React.ReactNode>;
  /** Off when no document is open: there is nothing to list or search then. */
  documentTabsEnabled: boolean;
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
export function Sidebar({ tab, onTabChange, panels, documentTabsEnabled }: Props) {
  const shown = documentTabsEnabled ? tab : "library";

  return (
    <ResizablePane
      side="left"
      storageKey="sidebar-width"
      label="左のパネルの幅を変える"
      minWidth={240}
      maxWidth={640}
      defaultWidth={300}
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
      </div>
      <div role="tabpanel" aria-label={TABS.find((t) => t.tab === shown)?.label} className="flex min-h-0 flex-1 flex-col">
        {panels[shown]}
      </div>
    </ResizablePane>
  );
}
