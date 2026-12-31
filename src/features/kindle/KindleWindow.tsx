import { useEffect, useRef, useState } from "react";
import { Languages, Loader2, ScanText, Square } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { TranslatedParagraph } from "@/lib/api/translations";
import { cn } from "@/lib/utils";

import { useKindle } from "./useKindle";

/** A narrow window to stand beside Kindle, with the translation of the page Kindle shows. */
export function KindleWindow() {
  const { watching, page, message, choose, stop, translate } = useKindle();
  const top = useRef<HTMLDivElement>(null);
  const busy = page?.status === "reading" || page?.status === "translating";

  // A new page is read from its beginning.
  useEffect(() => {
    if (page?.status === "reading") top.current?.scrollTo({ top: 0 });
  }, [page?.status]);

  return (
    <div className="bg-background text-foreground flex h-screen flex-col">
      {watching.status === "on" && (
        <header className="flex flex-col gap-2 border-b px-3 py-2">
          <div className="flex items-center gap-2 text-xs">
            <span aria-hidden className="size-2 shrink-0 rounded-full bg-green-600" />
            <span role="status" className="text-muted-foreground min-w-0 flex-1 truncate" title={watching.title}>
              接続中: {watching.title || "Kindle"}
            </span>
            <Button variant="outline" size="xs" onClick={() => void stop()}>
              <Square />
              停止
            </Button>
          </div>
          <Button onClick={() => void translate()}>
            <Languages />
            今のページを訳す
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
              Kindle for Mac で開いている英語のページを読み取り、このウィンドウに訳を出します。読み取るのは、選んだ Kindle
              のウィンドウだけです。画像も訳も保存せず、この Mac の外にも送りません。
            </p>
          )}
          <Button disabled={watching.status === "choosing"} onClick={() => void choose()}>
            <ScanText />
            {watching.status === "choosing" ? "選択画面で Kindle を選んでください" : "Kindle のウィンドウを選ぶ…"}
          </Button>
        </div>
      )}

      <div ref={top} className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        {watching.status === "on" && !page && (
          <p className="text-muted-foreground text-sm leading-relaxed">
            Kindle で読みたいページを開いて、「今のページを訳す」を押してください。
          </p>
        )}
        {busy && (
          <p className="text-muted-foreground mb-3 flex items-center gap-1.5 text-xs">
            <Loader2 className="size-3 shrink-0 animate-spin" />
            {page.status === "reading"
              ? "文字を読み取っています… (初回だけ 30 秒ほどかかります)"
              : `訳しています… ${page.done}/${page.paragraphs.length} 段落`}
          </p>
        )}
        {page?.status === "done" && page.paragraphs.length === 0 && (
          <p className="text-muted-foreground text-sm">このページには、読み取れる文字がありませんでした。</p>
        )}
        {page && page.status !== "reading" && page.paragraphs.map((paragraph, i) => <Paragraph key={i} paragraph={paragraph} />)}
      </div>
    </div>
  );
}

/**
 * A paragraph's translation. A click shows the English it was made from: words are now and then
 * misread from the picture, and that is where a strange translation can be checked.
 */
function Paragraph({ paragraph }: { paragraph: TranslatedParagraph }) {
  const [open, setOpen] = useState(false);
  const source = paragraph.sentences.map((s) => s.source).join(" ");
  const translated = paragraph.sentences.some((s) => s.translation !== "");
  // Until it is translated, the original stands in for it.
  if (!translated) return <p className="text-muted-foreground mb-3 text-sm leading-relaxed italic">{source}</p>;
  return (
    <div className="mb-3">
      <button
        type="button"
        aria-expanded={open}
        title={open ? "原文を隠す" : "読み取った原文を見る"}
        className="hover:bg-muted w-full cursor-pointer rounded-sm text-left text-sm leading-relaxed select-text"
        onClick={() => {
          // Selecting some words to copy is not a click on the paragraph.
          if (window.getSelection()?.isCollapsed !== false) setOpen(!open);
        }}
      >
        {paragraph.sentences.map((s) => s.translation).join("")}
      </button>
      {open && <p className="text-muted-foreground mt-1 border-l-2 pl-2.5 text-xs leading-relaxed">{source}</p>}
    </div>
  );
}
