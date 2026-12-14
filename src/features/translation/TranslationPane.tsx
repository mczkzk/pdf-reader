import { useEffect, useRef } from "react";
import { Loader2, RefreshCw, X } from "lucide-react";

import { ResizablePane } from "@/components/layout/ResizablePane";
import { Button } from "@/components/ui/button";
import type { ExpressionNote } from "@/lib/api/translations";
import { cn } from "@/lib/utils";

import type { HoveredSentence } from "./hover";
import type { PageTranslationState } from "@/features/prep/useBookWorker";

type Props = {
  pageNumber: number;
  state: PageTranslationState | undefined;
  hovered: HoveredSentence | null;
  onHover: (sentence: HoveredSentence | null) => void;
  onJump: (sentence: HoveredSentence) => void;
  onRetranslate: () => void;
  onRetry: () => void;
  onClose: () => void;
};

/** The translation of the page on screen, sentence by sentence, linked to the original. */
export function TranslationPane({ pageNumber, state, hovered, onHover, onJump, onRetranslate, onRetry, onClose }: Props) {
  const activeRef = useRef<HTMLSpanElement>(null);
  const activeKey = hovered && hovered.pageNumber === pageNumber ? hovered.start : null;

  // Pointing at a sentence in the PDF brings its translation into view.
  useEffect(() => {
    if (hovered?.from === "page") activeRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [hovered]);

  const paragraphs =
    state?.status === "translating" ? state.paragraphs : state?.status === "done" ? state.data.paragraphs : null;
  const notes = state?.status === "done" ? state.data.notes : undefined;

  return (
    <ResizablePane
      side="right"
      storageKey="translation-width"
      label="Resize translation"
      minWidth={280}
      maxWidth={1100}
      defaultWidth={520}
    >
      <header className="flex items-center gap-2 border-b px-3 py-1.5">
        <h2 className="text-sm font-semibold">Translation</h2>
        <span className="text-muted-foreground text-xs">Page {pageNumber}</span>
        <span className="flex-1" />
        {state?.status === "translating" && (
          <span className="text-muted-foreground flex items-center gap-1 text-xs">
            <Loader2 className="size-3 animate-spin" />
            {state.done}/{state.paragraphs.length}
          </span>
        )}
        <Button
          variant="ghost"
          size="xs"
          title={
            state?.status === "done"
              ? `Translate this page again and replace the saved translation (made with ${state.model})`
              : "Translate this page again"
          }
          disabled={state?.status !== "done"}
          onClick={onRetranslate}
        >
          <RefreshCw />
          Retranslate
        </Button>
        <Button variant="ghost" size="icon-xs" aria-label="Close translation" title="Close (⌘T)" onClick={onClose}>
          <X />
        </Button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3" onMouseLeave={() => onHover(null)}>
        {(!state || state.status === "loading") && <p className="text-muted-foreground text-sm">Preparing…</p>}
        {state?.status === "error" && (
          <div className="flex flex-col items-start gap-2 text-sm">
            <p className="text-destructive">{state.message}</p>
            <Button size="xs" variant="outline" onClick={onRetry}>
              <RefreshCw />
              Try again
            </Button>
          </div>
        )}
        {paragraphs && paragraphs.length === 0 && (
          <p className="text-muted-foreground text-sm">
            This page has no text to translate (it may be a picture or a scanned page).
          </p>
        )}
        {paragraphs && paragraphs.length > 0 && state?.status === "done" && (
          <ExpressionNotes
            pageNumber={pageNumber}
            notes={notes}
            writing={state.writingNotes}
            hovered={hovered}
            onHover={onHover}
            onJump={onJump}
          />
        )}
        {paragraphs?.map((paragraph, p) => (
          <p key={p} className="mb-3 text-sm leading-relaxed">
            {paragraph.sentences.map((s) => {
              const active = activeKey === s.start;
              const sentence: HoveredSentence = { pageNumber, start: s.start, end: s.end, from: "translation" };
              return (
                <span
                  key={s.start}
                  ref={active ? activeRef : undefined}
                  className={cn(
                    "cursor-pointer rounded-sm transition-colors",
                    active && "bg-blue-500/20",
                    s.translation === "" && "text-muted-foreground italic",
                  )}
                  title={s.source}
                  onMouseEnter={() => onHover(sentence)}
                  onClick={() => onJump(sentence)}
                >
                  {/* Until a sentence is translated, its original stands in for it. Japanese puts no
                      space after 。, but the original's English does need one. */}
                  {s.translation || s.source}
                  {/[。！？」』）]$/.test(s.translation) ? "" : " "}
                </span>
              );
            })}
          </p>
        ))}
      </div>
    </ResizablePane>
  );
}

/**
 * English expressions on the page worth learning, explained in Japanese. Pointing at one marks
 * it on the page; clicking scrolls the page to it.
 */
function ExpressionNotes({
  pageNumber,
  notes,
  writing,
  hovered,
  onHover,
  onJump,
}: {
  pageNumber: number;
  notes: ExpressionNote[] | undefined;
  writing: boolean;
  hovered: HoveredSentence | null;
  onHover: (sentence: HoveredSentence | null) => void;
  onJump: (sentence: HoveredSentence) => void;
}) {
  if (!notes) {
    return (
      <p className="text-muted-foreground mb-3 flex items-center gap-1.5 text-xs">
        {writing && <Loader2 className="size-3 animate-spin" />}
        {writing ? "英語の表現の解説を作っています…" : "英語の表現の解説は、このページを開いている間に作られます。"}
      </p>
    );
  }
  if (notes.length === 0) return null;
  return (
    <section aria-label="英語の表現" className="bg-background mb-4 rounded-md border p-2.5">
      <h3 className="text-muted-foreground mb-1.5 text-[11px] font-medium">このページの英語の表現</h3>
      <dl className="flex flex-col gap-2 text-xs">
        {notes.map((note, i) => {
          const place =
            note.start !== undefined && note.end !== undefined
              ? ({ pageNumber, start: note.start, end: note.end, from: "translation" } as const)
              : null;
          const active = place && hovered?.pageNumber === pageNumber && hovered.start === place.start && hovered.end === place.end;
          return (
            <div
              key={i}
              className={cn("rounded-sm px-1 py-0.5", place && "cursor-pointer", active && "bg-blue-500/15")}
              onMouseEnter={() => place && onHover(place)}
              onMouseLeave={() => onHover(null)}
              onClick={() => place && onJump(place)}
            >
              <dt>
                <span className="font-semibold">{note.expression}</span>
                <span className="text-muted-foreground"> … {note.meaning}</span>
              </dt>
              <dd className="text-muted-foreground mt-0.5 leading-relaxed">{note.explanation}</dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
