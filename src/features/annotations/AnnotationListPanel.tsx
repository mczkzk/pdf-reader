import { memo } from "react";
import { Bookmark as BookmarkIcon, Highlighter, PenLine, StickyNote, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { Annotation } from "@/lib/api/annotations";
import type { Bookmark } from "@/lib/api/bookmarks";

import { topOf } from "./useAnnotations";

type Props = {
  annotations: Annotation[];
  bookmarks: Bookmark[];
  /** The table of contents entry a page belongs to, to name bookmarks. */
  sectionTitleAt: (pageNumber: number) => string | null;
  onSelect: (pageNumber: number, y: number) => void;
  onSelectPage: (pageNumber: number) => void;
  onRemoveBookmark: (bookmark: Bookmark) => void;
};

/** The book's bookmarks, then every highlight, note and drawing, in reading order. */
export const AnnotationListPanel = memo(function AnnotationListPanel({
  annotations,
  bookmarks,
  sectionTitleAt,
  onSelect,
  onSelectPage,
  onRemoveBookmark,
}: Props) {
  if (annotations.length === 0 && bookmarks.length === 0) {
    return (
      <p className="text-muted-foreground px-3 pt-2 text-sm">
        ブックマーク・マーカー・付箋・手書きはまだありません。ツールバーの道具で付けるか、⌘D でページをブックマークできます。
      </p>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-1.5 py-1.5">
      {bookmarks.length > 0 && (
        <section aria-label="ブックマーク" className="mb-2">
          <h3 className="text-muted-foreground px-2 pb-1 text-[11px] font-medium tracking-wide uppercase">ブックマーク</h3>
          <ul>
            {bookmarks.map((b) => (
              <li key={b.id} className="group relative">
                <button
                  type="button"
                  onClick={() => onSelectPage(b.pageNumber)}
                  className="hover:bg-sidebar-accent flex w-full items-center gap-2 rounded-md py-1.5 pr-8 pl-2 text-left text-xs"
                >
                  <BookmarkIcon className="size-3.5 shrink-0 fill-current text-red-500" />
                  <span className="min-w-0 flex-1 truncate">{sectionTitleAt(b.pageNumber) ?? `${b.pageNumber} ページ`}</span>
                  <span className="text-muted-foreground shrink-0 tabular-nums">{b.pageNumber}</span>
                </button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`${b.pageNumber} ページのブックマークを外す`}
                  title="ブックマークを外す"
                  className="absolute top-1 right-1 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
                  onClick={() => onRemoveBookmark(b)}
                >
                  <X />
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {annotations.length > 0 && <AnnotationList annotations={annotations} onSelect={onSelect} />}
    </div>
  );
});

function AnnotationList({ annotations, onSelect }: Pick<Props, "annotations" | "onSelect">) {
  return (
    <ul aria-label="注釈">
      {annotations.map((a) => (
        <li key={a.id}>
          <button
            type="button"
            onClick={() => onSelect(a.pageNumber, topOf(a))}
            className="hover:bg-sidebar-accent flex w-full gap-2 rounded-md px-2 py-1.5 text-left text-xs"
          >
            <span
              className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-sm text-black/70 [&_svg]:size-3.5"
              style={{ background: a.color }}
            >
              {a.kind === "highlight" ? <Highlighter /> : a.kind === "note" ? <StickyNote /> : <PenLine />}
            </span>
            <span className="min-w-0 flex-1">
              <AnnotationSummary annotation={a} />
            </span>
            <span className="text-muted-foreground shrink-0 tabular-nums">{a.pageNumber}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function AnnotationSummary({ annotation: a }: { annotation: Annotation }) {
  if (a.kind === "highlight") {
    return (
      <>
        <span className="line-clamp-3">“{a.text || "…"}”</span>
        {a.data.comment && <span className="text-muted-foreground mt-0.5 line-clamp-3 block">{a.data.comment}</span>}
      </>
    );
  }
  if (a.kind === "note") return <span className="line-clamp-4 whitespace-pre-wrap">{a.text || "空の付箋"}</span>;
  return <span className="text-muted-foreground">手書き</span>;
}
