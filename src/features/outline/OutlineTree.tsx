import { memo, useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";

import type { OutlineItem } from "@/lib/pdf/outline";
import { cn } from "@/lib/utils";

type Props = {
  items: OutlineItem[];
  currentPage: number;
  onSelectPage: (pageNumber: number) => void;
};

export const OutlineTree = memo(function OutlineTree({ items, currentPage, onSelectPage }: Props) {
  const [openIds, setOpenIds] = useState(() => collectInitiallyOpen(items));
  const activePath = useMemo(() => findActivePath(items, currentPage), [items, currentPage]);

  function toggle(id: string) {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <ul role="tree" aria-label="目次" className="px-1.5 pb-2 text-sm">
      {items.map((item) => (
        <OutlineNode
          key={item.id}
          item={item}
          depth={0}
          openIds={openIds}
          activePath={activePath}
          onToggle={toggle}
          onSelectPage={onSelectPage}
        />
      ))}
    </ul>
  );
});

type NodeProps = {
  item: OutlineItem;
  depth: number;
  openIds: Set<string>;
  activePath: string[];
  onToggle: (id: string) => void;
  onSelectPage: (pageNumber: number) => void;
};

function OutlineNode({ item, depth, openIds, activePath, onToggle, onSelectPage }: NodeProps) {
  const hasChildren = item.children.length > 0;
  const isOpen = hasChildren && openIds.has(item.id);
  const onPath = activePath.includes(item.id);
  // Mark the deepest entry the reader can see: the current section itself, or the closed entry
  // that hides it.
  const isActive = onPath && (activePath[activePath.length - 1] === item.id || !isOpen);
  const { pageNumber } = item;

  return (
    <li role="treeitem" aria-expanded={hasChildren ? isOpen : undefined} aria-selected={isActive}>
      <div
        className={cn(
          "hover:bg-sidebar-accent flex items-start gap-0.5 rounded-md pr-2",
          isActive && "bg-sidebar-accent font-medium",
        )}
        style={{ paddingLeft: depth * 12 }}
      >
        {hasChildren ? (
          <button
            type="button"
            aria-label={isOpen ? `「${item.title}」を閉じる` : `「${item.title}」を開く`}
            className="text-muted-foreground hover:text-foreground mt-1 shrink-0 rounded p-0.5"
            onClick={() => onToggle(item.id)}
          >
            <ChevronRight className={cn("size-3.5 transition-transform", isOpen && "rotate-90")} />
          </button>
        ) : (
          <span className="w-[18px] shrink-0" />
        )}
        <button
          type="button"
          disabled={pageNumber === null}
          className="flex min-w-0 flex-1 items-start gap-2 py-1 text-left disabled:opacity-50"
          onClick={() => pageNumber !== null && onSelectPage(pageNumber)}
        >
          <span className="line-clamp-2 flex-1">{item.title}</span>
          {pageNumber !== null && (
            <span className="text-muted-foreground shrink-0 text-xs tabular-nums">{pageNumber}</span>
          )}
        </button>
      </div>
      {isOpen && (
        <ul role="group">
          {item.children.map((child) => (
            <OutlineNode
              key={child.id}
              item={child}
              depth={depth + 1}
              openIds={openIds}
              activePath={activePath}
              onToggle={onToggle}
              onSelectPage={onSelectPage}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

function collectInitiallyOpen(items: OutlineItem[]): Set<string> {
  const ids = new Set<string>();
  const visit = (list: OutlineItem[]) => {
    for (const item of list) {
      if (item.initiallyOpen) ids.add(item.id);
      visit(item.children);
    }
  };
  visit(items);
  return ids;
}

/**
 * The ids from the top level down to the section the reader is in: the last entry, in reading
 * order, that starts on or before the current page.
 */
function findActivePath(items: OutlineItem[], currentPage: number): string[] {
  let best: string[] = [];
  const visit = (list: OutlineItem[], path: string[]) => {
    for (const item of list) {
      const itemPath = [...path, item.id];
      if (item.pageNumber !== null && item.pageNumber <= currentPage) best = itemPath;
      visit(item.children, itemPath);
    }
  };
  visit(items, []);
  return best;
}
