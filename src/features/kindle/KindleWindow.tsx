import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2, RefreshCw, ScanText, Square } from "lucide-react";

import { NumberMark } from "@/components/NumberMark";
import { Button } from "@/components/ui/button";
import type { ModelNote } from "@/lib/ai/translate";
import type { TranslatedParagraph } from "@/lib/api/translations";
import { cn } from "@/lib/utils";

import { useKindle } from "./useKindle";

/** A narrow window to stand beside Kindle, with the translation of the page Kindle shows. */
export function KindleWindow() {
  const { watching, page, message, choose, stop, again, notesOf, notesMessage, retryNotes, turn } = useKindle();
  const top = useRef<HTMLDivElement>(null);
  const busy = page?.status === "reading" || page?.status === "translating";

  // A new page is read from its beginning.
  useEffect(() => top.current?.scrollTo({ top: 0 }), [turn]);

  return (
    <div className="bg-background text-foreground flex h-screen flex-col">
      {watching.status === "on" && (
        <header className="flex items-center gap-2 border-b px-3 py-2 text-xs">
          <span aria-hidden className="size-2 shrink-0 rounded-full bg-green-600" />
          <span role="status" className="text-muted-foreground min-w-0 flex-1 truncate" title={watching.title}>
            接続中: {watching.title || "Kindle"}
          </span>
          <Button variant="ghost" size="xs" title="今のページを読み取り直して、訳し直す" disabled={busy} onClick={() => void again()}>
            <RefreshCw />
            訳し直す
          </Button>
          <Button variant="outline" size="xs" title="Kindle の読み取りをやめる" onClick={() => void stop()}>
            <Square />
            停止
          </Button>
        </header>
      )}

      {message && (
        <p role="alert" className="text-destructive mx-3 mt-3 rounded-md border p-2 text-xs">
          {message}
        </p>
      )}

      {watching.status !== "on" && (
        <div className={cn("flex flex-col gap-3 px-3 py-4 text-sm", page && "border-b")}>
          {!page && (
            <p className="text-muted-foreground leading-relaxed">
              Kindle for Mac で開いている英語のページを読み取り、このウィンドウに訳を出します。ページをめくると、続けて訳します。読み取るのは、選んだ Kindle
              のウィンドウだけです。画像と英文は保存しません。訳と英語の解説はこの
              Mac に残し、同じページをまた開いたときに使います。外には何も送りません。
            </p>
          )}
          <Button disabled={watching.status === "choosing"} onClick={() => void choose()}>
            <ScanText />
            {watching.status === "choosing" ? "選択画面で Kindle を選んでください" : "Kindle のウィンドウを選ぶ…"}
          </Button>
        </div>
      )}

      <div ref={top} className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        {busy && (
          <p className="text-muted-foreground mb-3 flex items-center gap-1.5 text-xs">
            <Loader2 className="size-3 shrink-0 animate-spin" />
            {page.status === "reading"
              ? "文字を読み取っています… (初回だけ 30 秒ほどかかります)"
              : `訳しています… ${page.done}/${page.paragraphs.length} 段落`}
          </p>
        )}
        {notesMessage && (
          <div className="mb-3 flex flex-col items-start gap-1.5 text-xs">
            <p className="text-destructive">英語の解説を作れませんでした。{notesMessage}</p>
            <Button size="xs" variant="outline" onClick={retryNotes}>
              <RefreshCw />
              もう一度試す
            </Button>
          </div>
        )}
        {page?.status === "done" && page.paragraphs.length === 0 && (
          <p className="text-muted-foreground text-sm">このページには、読み取れる文字がありませんでした。</p>
        )}
        {page &&
          page.status !== "reading" &&
          page.paragraphs.map((paragraph, i) => (
          <Fragment key={`${turn}-${i}`}>
            {/* Otherwise the reader would look for these words on the page in vain. */}
            {i === 0 && page.fromPrevious && <Edge>↑ 前のページから続く文を、つなげて訳しています</Edge>}
            <Paragraph paragraph={paragraph} notesOf={notesOf} />
            {i === page.paragraphs.length - 1 && page.intoNext && <Edge>↓ 次のページへ続く文を、つなげて訳しています</Edge>}
          </Fragment>
        ))}
      </div>
    </div>
  );
}

function Edge({ children }: { children: ReactNode }) {
  return <p className="text-muted-foreground mb-1 text-xs">{children}</p>;
}

/** The notes on a paragraph, or `null` while there are none and none are being written. */
type NotesOf = (text: string) => ModelNote[] | "writing" | null;

/**
 * A paragraph's translation, the English it was made from, and notes on its hard expressions. A
 * click leaves only the translation. Words are now and then misread from the picture, and the English is also where a
 * strange translation can be checked.
 */
function Paragraph({ paragraph, notesOf }: { paragraph: TranslatedParagraph; notesOf: NotesOf }) {
  const [open, setOpen] = useState(true);
  /** The sentence pointed at, on either side. */
  const [active, setActive] = useState<number | null>(null);
  /** The expression of the note pointed at. */
  const [expression, setExpression] = useState<string | null>(null);
  const { sentences } = paragraph;
  const source = sentences.map((s) => s.source).join(" ");
  const translated = sentences.some((s) => s.translation !== "");
  const paired = sentences.every((s) => s.translation !== "");
  // Until it is translated, the original stands in for it.
  if (!translated) return <p className="text-muted-foreground mb-3 text-sm leading-relaxed italic">{source}</p>;

  // Only marked with both sides in sight: on the translation alone it would mean nothing.
  const sentence = (i: number, content: ReactNode) => (
    <span
      key={i}
      className={cn("rounded-sm transition-colors", open && active === i && "bg-blue-500/20")}
      onMouseEnter={() => setActive(i)}
      onMouseLeave={() => setActive(null)}
    >
      {content}
    </span>
  );
  return (
    <div className="mb-3">
      <button
        type="button"
        aria-expanded={open}
        title={open ? "原文と解説を閉じる" : "原文と英語の解説を見る"}
        className={cn("w-full cursor-pointer rounded-sm text-left text-sm leading-relaxed select-text", !open && "hover:bg-muted")}
        onClick={() => {
          // Selecting some words to copy is not a click on the paragraph.
          if (window.getSelection()?.isCollapsed !== false) setOpen(!open);
        }}
      >
        {sentences.map((s, i) => [
          sentence(i, s.translation),
          // Without a translation of its own, it is in the one of the first sentence.
          paired && <NumberMark key={`${i}-number`} source={s.source} translation={s.translation} />,
        ])}
      </button>
      {open && (
        <>
          <p className="text-muted-foreground mt-1 border-l-2 pl-2.5 text-xs leading-relaxed">
            {sentences.flatMap((s, i) => [i > 0 && " ", sentence(i, <Marked text={s.source} expression={expression} />)])}
          </p>
          <Notes notes={notesOf(source)} onPoint={setExpression} />
        </>
      )}
    </div>
  );
}

/** A sentence with one expression in it marked, where it has it. */
function Marked({ text, expression }: { text: string; expression: string | null }) {
  const at = expression === null ? -1 : text.toLowerCase().indexOf(expression.toLowerCase());
  if (expression === null || at === -1) return text;
  const end = at + expression.length;
  return (
    <>
      {text.slice(0, at)}
      <mark className="text-foreground rounded-sm bg-amber-400/40">{text.slice(at, end)}</mark>
      {text.slice(end)}
    </>
  );
}

/** Notes on the hard expressions of one paragraph. */
function Notes({ notes, onPoint }: { notes: ReturnType<NotesOf>; onPoint: (expression: string | null) => void }) {
  if (notes === "writing") {
    return (
      <p className="text-muted-foreground mt-1.5 flex items-center gap-1.5 text-xs">
        <Loader2 className="size-3 shrink-0 animate-spin" />
        難しい英語の表現の解説を作っています…
      </p>
    );
  }
  if (notes === null || notes.length === 0) return null;
  return (
    <dl aria-label="英語の表現" className="mt-1.5 flex flex-col gap-1 border-l-2 border-amber-400/70 pl-2.5 text-xs">
      {notes.map((note, i) => (
        <div
          key={i}
          className="hover:bg-amber-400/15 rounded-sm px-1 py-0.5"
          onMouseEnter={() => onPoint(note.expression.trim())}
          onMouseLeave={() => onPoint(null)}
        >
          <dt>
            <span className="font-semibold">{note.expression}</span>
            <span className="text-muted-foreground"> … {note.meaning}</span>
          </dt>
          <dd className="text-muted-foreground leading-relaxed">{note.explanation}</dd>
        </div>
      ))}
    </dl>
  );
}
