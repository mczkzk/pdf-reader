import { cn } from "@/lib/utils";

export type SidebarTab = "library" | "pages" | "contents" | "search";

type Props = {
  tab: SidebarTab;
  onTabChange: (tab: SidebarTab) => void;
  library: React.ReactNode;
  pages: React.ReactNode;
  contents: React.ReactNode;
  search: React.ReactNode;
  /** Off when no document is open: there is nothing to list or search then. */
  documentTabsEnabled: boolean;
};

/** The left pane. More tabs (bookmarks, reading history) will join these later. */
export function Sidebar({ tab, onTabChange, library, pages, contents, search, documentTabsEnabled }: Props) {
  const shown = documentTabsEnabled ? tab : "library";
  const panels = { library, pages, contents, search };

  return (
    <aside className="bg-sidebar text-sidebar-foreground flex h-full w-64 shrink-0 flex-col border-r">
      <div role="tablist" aria-label="Sidebar" className="flex gap-1 border-b px-2 py-1.5">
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
      </div>
      <div role="tabpanel" className="flex min-h-0 flex-1 flex-col">
        {panels[shown]}
      </div>
    </aside>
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
        "rounded-md px-2 py-1 text-xs font-medium disabled:opacity-40",
        active ? "bg-sidebar-accent text-sidebar-accent-foreground" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}
