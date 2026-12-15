import { useEffect, useRef } from "react";
import { ChevronDown, ChevronUp, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import type { SearchState } from "./useSearch";

type Props = {
  search: SearchState;
  /** Changes when Cmd+F is pressed, to move the cursor into the search box. */
  focusRequest: number;
};

export function SearchPanel({ search, focusRequest }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const activeItemRef = useRef<HTMLLIElement>(null);
  const { query, results, searching, isCapped, activeIndex } = search;

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusRequest]);

  // Keep the selected result visible in the list when stepping with Enter.
  useEffect(() => {
    activeItemRef.current?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const trimmed = query.trim();
  const status =
    trimmed === ""
      ? null
      : searching
        ? `検索中… ${results.length} 件`
        : results.length === 0
          ? "見つかりません"
          : `${activeIndex === null ? "" : `${activeIndex + 1} / `}${results.length}${isCapped ? "+" : ""} 件`;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-col gap-1.5 px-2 pt-2 pb-1.5">
        <div className="relative">
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2" />
          <input
            ref={inputRef}
            type="search"
            aria-label="この本の中を検索"
            placeholder="この本の中を検索"
            className="border-input bg-background h-8 w-full rounded-md border pr-2 pl-7 text-sm"
            value={query}
            onChange={(e) => search.setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (e.shiftKey) search.previous();
                else search.next();
              }
            }}
          />
        </div>
        {status && (
          <div className="text-muted-foreground flex items-center justify-between text-xs">
            <span aria-live="polite">{status}</span>
            <span className="flex">
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="前の一致"
                title="前の一致 (⇧Enter)"
                disabled={results.length === 0}
                onClick={search.previous}
              >
                <ChevronUp />
              </Button>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="次の一致"
                title="次の一致 (Enter)"
                disabled={results.length === 0}
                onClick={search.next}
              >
                <ChevronDown />
              </Button>
            </span>
          </div>
        )}
      </div>

      <ul className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2" aria-label="検索結果">
        {results.map((result, i) => (
          <li key={`${result.pageNumber}:${result.indexOnPage}`} ref={i === activeIndex ? activeItemRef : undefined}>
            <button
              type="button"
              onClick={() => search.select(i)}
              className={cn(
                "hover:bg-sidebar-accent flex w-full gap-2 rounded-md px-2 py-1.5 text-left text-xs",
                i === activeIndex && "bg-sidebar-accent",
              )}
            >
              <span className="text-muted-foreground w-8 shrink-0 text-right tabular-nums">{result.pageNumber}</span>
              <span className="line-clamp-3 min-w-0 flex-1 break-words">
                {result.before}
                <mark className="rounded-sm bg-orange-200 px-0.5 text-inherit dark:bg-orange-800">{result.text}</mark>
                {result.after}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
