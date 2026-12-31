import { Fragment, memo, useEffect, useRef, type ReactNode } from "react";
import { Check, Ellipsis, Loader2, RefreshCw } from "lucide-react";
import { DropdownMenu } from "radix-ui";

import { NumberMark } from "@/components/NumberMark";
import { Button } from "@/components/ui/button";
import type { BookLanguage } from "@/lib/api/documents";
import type { ExpressionNote } from "@/lib/api/translations";
import { cn } from "@/lib/utils";

import type { HoveredSentence } from "./hover";
import type { PageLanguage, PageTranslationState } from "@/features/prep/useBookWorker";

type Props = {
  pageNumber: number;
  state: PageTranslationState | undefined;
  hovered: HoveredSentence | null;
  onHover: (sentence: HoveredSentence | null) => void;
  onJump: (sentence: HoveredSentence) => void;
  /** Translates the page again; with a language, as the reader says the page is in it. */
  onRetranslate: (pageNumber: number, as?: PageLanguage) => void;
  onRetry: (pageNumber: number) => void;
  /** The language the book is in: a Japanese book is not translated at all. */
  bookLanguage: BookLanguage | null;
  /** Whether the reader chose that language (a guess by the app otherwise). */
  bookLanguageByReader: boolean;
  onSetBookLanguage: (language: BookLanguage) => void;
};

const MENU_ITEM =
  "data-[highlighted]:bg-accent cursor-default rounded-sm px-2 py-1.5 outline-none select-none data-[disabled]:opacity-50";
const MENU_LABEL = "text-muted-foreground px-2 py-1 text-xs";

/** The translation of the page on screen, sentence by sentence, linked to the original. */
export const TranslationPane = memo(function TranslationPane({
  pageNumber,
  state,
  hovered,
  onHover,
  onJump,
  onRetranslate,
  onRetry,
  bookLanguage,
  bookLanguageByReader,
  onSetBookLanguage,
}: Props) {
  const activeRef = useRef<HTMLSpanElement>(null);
  const activeKey = hovered && hovered.pageNumber === pageNumber ? hovered.start : null;

  // Pointing at a sentence in the PDF brings its translation into view.
  useEffect(() => {
    if (hovered?.from === "page") activeRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [hovered]);

  const paragraphs =
    state?.status === "translating" ? state.paragraphs : state?.status === "done" ? state.data.paragraphs : null;
  // Notes saved by older versions for expressions that are not on the page (made up by the AI)
  // are not shown; none are saved any more.
  const notes = state?.status === "done" ? state.data.notes?.filter((n) => n.start !== undefined) : undefined;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b px-3 py-1">
        <span className="text-muted-foreground text-xs">{pageNumber} ページ</span>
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
              ? `このページを訳し直して、保存した訳を置き換える (今の訳は ${state.model})`
              : "このページを訳し直す"
          }
          // Not offered on a page that has no translation to do again: there it looked like the
          // way to get one, next to the button that really is.
          className={cn(state?.status === "done" && state.data.alreadyJapanese && "invisible")}
          disabled={state?.status !== "done"}
          onClick={() => onRetranslate(pageNumber)}
        >
          <RefreshCw />
          訳し直す
        </Button>
        {/* Everything that decides what is translated is here, for the page and for the
            book, so the reader does not have to look for it in two places. */}
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <Button variant="ghost" size="icon-xs" aria-label="翻訳の操作" title="翻訳の操作">
              <Ellipsis />
            </Button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              align="end"
              sideOffset={4}
              className="bg-popover text-popover-foreground z-50 min-w-56 rounded-md border p-1 text-sm shadow-md"
            >
              {/* Two choices each, with a mark on the one in force: what is so now and what
                  it can be changed to are read at a glance, with no sentence to work out. */}
              <DropdownMenu.Label className={MENU_LABEL}>このページ</DropdownMenu.Label>
              <DropdownMenu.RadioGroup
                value={state?.status !== "done" ? "" : state.data.alreadyJapanese ? "japanese" : "english"}
                onValueChange={(as) => onRetranslate(pageNumber, as as PageLanguage)}
              >
                <Choice value="english" disabled={state?.status !== "done"}>
                  翻訳する
                </Choice>
                <Choice value="japanese" disabled={state?.status !== "done"}>
                  翻訳しない
                </Choice>
              </DropdownMenu.RadioGroup>
              <DropdownMenu.Separator className="bg-border my-1 h-px" />
              {/* Whether the app guessed is said too: a guess is the thing to check when a book
                  is translated that should not be, or the other way round. */}
              <DropdownMenu.Label className={MENU_LABEL}>
                この本{bookLanguage === null ? " (言語を判定中)" : bookLanguageByReader ? " (自分で指定)" : " (自動判定)"}
              </DropdownMenu.Label>
              <DropdownMenu.RadioGroup
                value={bookLanguage ?? ""}
                onValueChange={(language) => onSetBookLanguage(language as BookLanguage)}
              >
                <Choice value="english" disabled={bookLanguage === null}>
                  英語の本: 全ページを翻訳する
                </Choice>
                <Choice value="japanese" disabled={bookLanguage === null}>
                  日本語の本: 翻訳しない
                </Choice>
              </DropdownMenu.RadioGroup>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3" onMouseLeave={() => onHover(null)}>
        {!state && <p className="text-muted-foreground text-sm">このページはまだ翻訳していません。すぐ始めます…</p>}
        {state?.status === "error" && (
          <div className="flex flex-col items-start gap-2 text-sm">
            <p className="text-destructive">{state.message}</p>
            <Button size="xs" variant="outline" onClick={() => onRetry(pageNumber)}>
              <RefreshCw />
              もう一度試す
            </Button>
          </div>
        )}
        {state?.status === "done" && state.data.alreadyJapanese && (
          <div className="flex flex-col items-start gap-2 text-sm">
            {/* Says which of the two reasons it is. The button is for this page; the language
                of the whole book is in the menu above. */}
            <p className="text-muted-foreground">
              {bookLanguage === "japanese" ? "日本語の本なので、翻訳しません。" : "このページは日本語なので、翻訳しません。"}
            </p>
            <Button size="xs" variant="outline" onClick={() => onRetranslate(pageNumber, "english")}>
              {bookLanguage === "japanese" ? "このページだけ翻訳する" : "それでも翻訳する"}
            </Button>
          </div>
        )}
        {paragraphs && paragraphs.length === 0 && !(state?.status === "done" && state.data.alreadyJapanese) && (
          <p className="text-muted-foreground text-sm">
            このページには訳せる文字がありません (画像やスキャンしたページかもしれません)。
          </p>
        )}
        {state?.status === "done" && paragraphs && paragraphs.length > 0 && !notes && (
          <p className="text-muted-foreground mb-3 flex items-center gap-1.5 text-xs">
            {state.writingNotes && <Loader2 className="size-3 animate-spin" />}
            {state.writingNotes
              ? "難しい英語の表現の解説を作っています…"
              : state.notesMessage
                ? `難しい英語の表現の解説は、まだ作れません。${state.notesMessage}`
                : "難しい英語の表現の解説は、このページを開いている間に作られます。"}
          </p>
        )}
        {paragraphs?.map((paragraph, p) => {
          // Each note goes right under the paragraph its expression is in, so the explanation sits
          // next to the sentence that needs it.
          const from = paragraph.sentences[0]?.start ?? 0;
          const to = paragraph.sentences[paragraph.sentences.length - 1]?.end ?? 0;
          // Without a translation of its own, a sentence is in the one of the first.
          const paired = paragraph.sentences.every((s) => s.translation !== "");
          const here = notes?.filter((n) => n.start !== undefined && n.start >= from && n.start < to) ?? [];
          return (
            <div key={p} className="mb-3">
              <p className="text-sm leading-relaxed">
                {paragraph.sentences.map((s) => {
                  // A translation saved before the page was split more finely can hold several of the
                  // sentences that are read aloud one by one, so anywhere inside it counts.
                  const active =
                    activeKey !== null &&
                    (hovered?.from === "page" ? activeKey >= s.start && activeKey < s.end : activeKey === s.start);
                  const sentence: HoveredSentence = { pageNumber, start: s.start, end: s.end, from: "translation" };
                  return (
                    <Fragment key={s.start}>
                      <span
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
                      {paired && <NumberMark source={s.source} translation={s.translation} />}
                    </Fragment>
                  );
                })}
              </p>
              {here.length > 0 && (
                <ExpressionNotes pageNumber={pageNumber} notes={here} hovered={hovered} onHover={onHover} onJump={onJump} />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
});

/** One of two choices in the menu; the one in force has a check mark. */
function Choice({ value, disabled, children }: { value: string; disabled: boolean; children: ReactNode }) {
  return (
    <DropdownMenu.RadioItem value={value} disabled={disabled} className={cn(MENU_ITEM, "relative pl-7")}>
      <DropdownMenu.ItemIndicator className="absolute top-0 left-2 inline-flex h-full items-center">
        <Check className="size-3.5" />
      </DropdownMenu.ItemIndicator>
      {children}
    </DropdownMenu.RadioItem>
  );
}

/**
 * English expressions worth learning, explained in Japanese, under the paragraph they are in.
 * Pointing at one marks it on the page; clicking brings it into view there.
 */
function ExpressionNotes({
  pageNumber,
  notes,
  hovered,
  onHover,
  onJump,
}: {
  pageNumber: number;
  notes: ExpressionNote[];
  hovered: HoveredSentence | null;
  onHover: (sentence: HoveredSentence | null) => void;
  onJump: (sentence: HoveredSentence) => void;
}) {
  return (
    <dl aria-label="英語の表現" className="mt-1.5 flex flex-col gap-1 border-l-2 border-amber-400/70 pl-2.5 text-xs">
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
            <dd className="text-muted-foreground leading-relaxed">{note.explanation}</dd>
          </div>
        );
      })}
    </dl>
  );
}
