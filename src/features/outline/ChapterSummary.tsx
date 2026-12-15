import { useEffect, useState } from "react";
import { ChevronRight, Loader2, Play, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { getSummary, type Summary } from "@/lib/api/summaries";
import type { Chapter } from "@/lib/pdf/outline";
import { chapterKey } from "@/lib/pdf/outline";
import { cn } from "@/lib/utils";
import { useRememberedToggle } from "@/lib/useRememberedToggle";

/** What the background preparation is doing about one chapter's summary right now. */
export type SummaryWork = { chapter: string; status: "writing" } | { chapter: string; status: "error"; message: string };

type Props = {
  documentId: number;
  /** The chapter the page on screen belongs to. */
  chapter: Chapter;
  work: SummaryWork | null;
  /** Goes up whenever a summary is saved, so the one shown is read again. */
  savedCount: number;
  /** How many of the book's chapters have a summary, and how many chapters there are. */
  summarized: number;
  chapterCount: number;
  /** Writes this chapter's summary now (again, if there is one). */
  onWrite: (chapter: Chapter) => void;
};

/**
 * The gist of the chapter being read, at the top of the table of contents: for a look ahead
 * before reading, or to go over it afterward. Summaries are written in the background while the
 * book is open, so it is usually there without asking.
 */
export function ChapterSummary({ documentId, chapter, work, savedCount, summarized, chapterCount, onWrite }: Props) {
  const [open, toggleOpen] = useRememberedToggle("chapter-summary-open", true);
  const [saved, setSaved] = useState<Summary | null | undefined>(undefined);
  const key = chapterKey(chapter);
  const { firstPage, lastPage } = chapter;

  // Another chapter: what is shown belongs to the old one, so it goes at once.
  useEffect(() => setSaved(undefined), [documentId, firstPage, lastPage]);
  // Read again whenever a summary is saved, without clearing: most saves are of other
  // chapters, and the one being read should not blink each time.
  useEffect(() => {
    let cancelled = false;
    getSummary(documentId, firstPage, lastPage)
      .then((summary) => !cancelled && setSaved(summary))
      .catch(() => !cancelled && setSaved(null));
    return () => {
      cancelled = true;
    };
  }, [documentId, firstPage, lastPage, savedCount]);

  const mine = work?.chapter === key ? work : null;
  const writing = mine?.status === "writing";

  return (
    <section aria-label="この章の要約" className="mx-1.5 mb-2 rounded-md border text-sm">
      <button type="button" aria-expanded={open} className="flex w-full items-center gap-1 px-2 py-1.5 text-left" onClick={toggleOpen}>
        <ChevronRight className={cn("text-muted-foreground size-3.5 shrink-0 transition-transform", open && "rotate-90")} />
        <span className="text-xs font-semibold">この章の要約</span>
        <span className="text-muted-foreground min-w-0 flex-1 truncate text-xs">{chapter.title}</span>
      </button>
      {open && (
        <div className="flex flex-col gap-1.5 border-t px-2 py-2">
          {saved && <p className="leading-relaxed break-words whitespace-pre-wrap">{saved.text}</p>}
          {writing && (
            <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
              <Loader2 className="size-3 animate-spin" />
              {saved ? "作り直しています…" : "作っています…"}
            </p>
          )}
          {mine?.status === "error" && <p className="text-destructive text-xs">{mine.message}</p>}
          {saved === null && !writing && (
            <p className="text-muted-foreground text-xs">
              まだありません。本を開いている間に、この Mac の AI が裏で順番に作ります (とても長い章は自動では作りません)。
            </p>
          )}
          {saved !== undefined && !writing && (
            <div className="text-muted-foreground flex items-center gap-2 text-xs">
              {saved && (
                <span className="min-w-0 flex-1 truncate">
                  {firstPage === lastPage ? firstPage : `${firstPage}〜${lastPage}`} ページ ({saved.model})
                </span>
              )}
              <Button variant="ghost" size="xs" onClick={() => onWrite(chapter)}>
                {saved ? <RefreshCw /> : <Play />}
                {saved ? "作り直す" : "今作る"}
              </Button>
            </div>
          )}
          {/* How the whole book is coming along is said here, where summaries are read. */}
          {summarized < chapterCount && (
            <p role="status" className="text-muted-foreground flex items-center gap-1.5 border-t pt-1.5 text-xs tabular-nums">
              {work?.status === "writing" && <Loader2 className="size-3 animate-spin" />}
              本全体の要約: {summarized} / {chapterCount} 章
            </p>
          )}
        </div>
      )}
    </section>
  );
}
