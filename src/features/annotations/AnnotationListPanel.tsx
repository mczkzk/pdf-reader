import { Highlighter, PenLine, StickyNote } from "lucide-react";

import type { Annotation } from "@/lib/api/annotations";

import { topOf } from "./useAnnotations";

type Props = {
  annotations: Annotation[];
  onSelect: (pageNumber: number, y: number) => void;
};

/** Every highlight, note and drawing in the book, in reading order. */
export function AnnotationListPanel({ annotations, onSelect }: Props) {
  if (annotations.length === 0) {
    return (
      <p className="text-muted-foreground px-3 pt-2 text-sm">
        No highlights, notes or drawings yet. Pick a tool in the toolbar to add one.
      </p>
    );
  }

  return (
    <ul aria-label="Annotations" className="min-h-0 flex-1 overflow-y-auto px-1.5 py-1.5">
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
  if (a.kind === "note") return <span className="line-clamp-4 whitespace-pre-wrap">{a.text || "Empty note"}</span>;
  return <span className="text-muted-foreground">Drawing</span>;
}
