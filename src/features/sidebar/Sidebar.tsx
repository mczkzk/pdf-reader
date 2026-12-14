import { ResizablePane } from "@/components/layout/ResizablePane";
import { cn } from "@/lib/utils";

export type SidebarTab = "library" | "pages" | "contents" | "search" | "notes";

type Props = {
  tab: SidebarTab;
  onTabChange: (tab: SidebarTab) => void;
  library: React.ReactNode;
  pages: React.ReactNode;
  contents: React.ReactNode;
  search: React.ReactNode;
  notes: React.ReactNode;
  /** Off when no document is open: there is nothing to list or search then. */
  documentTabsEnabled: boolean;
};

/** The left pane. More tabs (bookmarks, reading history) will join these later. */
export function Sidebar({
  tab,
  onTabChange,
  library,
  pages,
  contents,
  search,
  notes,
  documentTabsEnabled,
}: Props) {
  const shown = documentTabsEnabled ? tab : "library";
  const panels = { library, pages, contents, search, notes };
  return (
    <ResizablePane
      side="left"
      storageKey="sidebar-width"
      label="Resize sidebar"
      minWidth={200}
      maxWidth={560}
      defaultWidth={288}
    >
      <div role="tablist" aria-label="Sidebar" className="flex gap-0.5 border-b px-1.5 py-1.5">
        <TabButton active={shown === "library"} onClick={() => onTabChange("library")}>
          Library
        </TabButton>
        <TabButton active={shown === "pages"} disabled={!documentTabsEnabled} onClick={() => onTabChange("pages")}>
          Pages
        </TabButton>
        <TabButton
          active={shown === "contents"}
          disabled={!documentTabsEnabled}
          onClick={() => onTabChange("contents")}
        >
          Contents
        </TabButton>
        <TabButton active={shown === "search"} disabled={!documentTabsEnabled} onClick={() => onTabChange("search")}>
          Search
        </TabButton>
        <TabButton active={shown === "notes"} disabled={!documentTabsEnabled} onClick={() => onTabChange("notes")}>
          Notes
        </TabButton>
      </div>
      <div role="tabpanel" className="flex min-h-0 flex-1 flex-col">
        {panels[shown]}
      </div>
    </ResizablePane>
  );
}

function TabButton({
  active,
  disabled,
  onClick,
  children,
}: {
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        // Equal shares of the width, so all tabs fit even when the sidebar is narrow.
        "min-w-0 flex-1 truncate rounded-md px-1 py-1 text-xs font-medium disabled:opacity-40",
        active ? "bg-sidebar-accent text-sidebar-accent-foreground" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}
