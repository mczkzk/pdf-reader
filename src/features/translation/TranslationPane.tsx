import { useEffect, useRef } from "react";
import { Loader2, RefreshCw, X } from "lucide-react";

import { ResizablePane } from "@/components/layout/ResizablePane";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import type { HoveredSentence } from "./hover";
import type { PageTranslationState } from "./useTranslation";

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

  const paragraphs = state && (state.status === "translating" || state.status === "done") ? state.paragraphs : null;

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
