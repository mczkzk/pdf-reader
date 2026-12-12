import { useState } from "react";

import { cn } from "@/lib/utils";

type Tab = "library" | "contents";

type Props = {
  library: React.ReactNode;
  contents: React.ReactNode;
  /** Off when no document is open, since there is no table of contents to show. */
  contentsEnabled: boolean;
};

/** The left pane. More tabs (bookmarks, reading history) will join these later. */
export function Sidebar({ library, contents, contentsEnabled }: Props) {
  const [tab, setTab] = useState<Tab>("library");
  const shown = contentsEnabled ? tab : "library";

  return (
    <aside className="bg-sidebar text-sidebar-foreground flex h-full w-64 shrink-0 flex-col border-r">
      <div role="tablist" aria-label="Sidebar" className="flex gap-1 border-b px-2 py-1.5">
        <TabButton active={shown === "library"} onClick={() => setTab("library")}>
          Library
        </TabButton>
        <TabButton active={shown === "contents"} disabled={!contentsEnabled} onClick={() => setTab("contents")}>
          Contents
        </TabButton>
      </div>
      <div role="tabpanel" className="flex min-h-0 flex-1 flex-col">
        {shown === "library" ? library : contents}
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
