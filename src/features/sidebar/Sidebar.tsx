import { useState } from "react";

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

const MIN_WIDTH = 200;
const MAX_WIDTH = 560;
const DEFAULT_WIDTH = 288;
// A window size preference, not reading data, so it lives in the web view's storage, not the library.
const WIDTH_KEY = "sidebar-width";

function savedWidth(): number {
  const value = Number(localStorage.getItem(WIDTH_KEY));
  return Number.isFinite(value) && value >= MIN_WIDTH && value <= MAX_WIDTH ? value : DEFAULT_WIDTH;
}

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
  const [width, setWidth] = useState(savedWidth);

  function startResize(e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startWidth = width;
    let latest = startWidth;
    const onMove = (move: PointerEvent) => {
      latest = Math.min(Math.max(startWidth + move.clientX - startX, MIN_WIDTH), MAX_WIDTH);
      setWidth(latest);
    };
    const onUp = () => {
      handle.removeEventListener("pointermove", onMove);
      localStorage.setItem(WIDTH_KEY, String(latest));
    };
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp, { once: true });
  }

  return (
    <aside
      className="bg-sidebar text-sidebar-foreground relative flex h-full shrink-0 flex-col border-r"
      style={{ width }}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize sidebar"
        aria-valuenow={width}
        aria-valuemin={MIN_WIDTH}
        aria-valuemax={MAX_WIDTH}
        className="hover:bg-primary/20 absolute inset-y-0 -right-1 z-20 w-2 cursor-col-resize"
        onPointerDown={startResize}
        onDoubleClick={() => {
          setWidth(DEFAULT_WIDTH);
          localStorage.setItem(WIDTH_KEY, String(DEFAULT_WIDTH));
        }}
      />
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
        // Equal shares of the width, so all tabs fit even when the sidebar is narrow.
        "min-w-0 flex-1 truncate rounded-md px-1 py-1 text-xs font-medium disabled:opacity-40",
        active ? "bg-sidebar-accent text-sidebar-accent-foreground" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}
