import { useEffect, useRef, useState } from "react";
import { BookOpenText, ListCollapse, Loader2, RefreshCw, Send, Square, Trash2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { OLLAMA_URL } from "@/lib/ai/ollama";
import type { Chapter } from "@/lib/pdf/outline";
import { cn } from "@/lib/utils";

import type { AiAssistant, Turn } from "./useAiAssistant";
import type { PageSelection } from "./useTextSelection";

type Props = {
  assistant: AiAssistant;
  documentId: number;
  selection: PageSelection | null;
  onClearSelection: () => void;
  currentPage: number;
  /** The chapter the page on screen belongs to, from the table of contents. */
  chapter: Chapter | null;
  /** The text of a page, read when a request needs it. */
  readPage: (pageNumber: number) => Promise<string>;
};

// The buttons cover the two common needs while reading:
// - わかりやすく説明: one passage is hard to follow. Needs a selection: explaining a whole page
//   gives a vague answer.
// - 要約: get the gist of a chapter before reading it, or recall it after. Pages are an accident of
//   printing, so the unit is the chapter (or a selected passage), never the page.
export function AiPanel({ assistant, documentId, selection, onClearSelection, currentPage, chapter, readPage }: Props) {
  const { connection, model, turns, writing } = assistant;
  const [question, setQuestion] = useState("");
  const [preparing, setPreparing] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  // Follow the answer as it is written.
  const last = turns[turns.length - 1];
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [turns.length, last?.answer, last?.progress?.done]);

  function explain() {
    if (!selection) return;
    void assistant.run({ kind: "explain", source: { kind: "selection", ...selection } });
  }

  function summarize() {
    if (selection) {
      void assistant.run({ kind: "summarize", source: { kind: "selection", ...selection } });
    } else if (chapter) {
      void assistant.summarizeChapter({ documentId, chapter, readPage, fresh: false });
    }
  }

  async function ask() {
    const q = question.trim();
    if (q === "") return;
    let source;
    if (selection) source = { kind: "selection" as const, ...selection };
    else {
      setPreparing(true);
      try {
        source = { kind: "page" as const, text: (await readPage(currentPage)).trim(), pageNumber: currentPage };
      } finally {
        setPreparing(false);
      }
    }
    setQuestion("");
    void assistant.run({ kind: "ask", source, question: q });
  }

  const ready = connection.status === "ready" && model !== null;
  const busy = writing || preparing;
  const summarizeTitle = selection
    ? "選んだ範囲の要点をまとめる"
    : chapter
      ? `「${chapter.title}」(p.${chapter.firstPage}–${chapter.lastPage}) の要点をまとめる`
      : "目次がないので章が分かりません。要約したい範囲を選んでください";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex items-center gap-2 border-b px-3 py-1.5">
        {connection.status === "ready" && connection.models.length > 0 ? (
          <select
            aria-label="AI モデル"
            className="border-input bg-background h-7 min-w-0 flex-1 rounded-md border px-1.5 text-xs"
            value={model ?? ""}
            onChange={(e) => assistant.setModel(e.target.value)}
          >
            {connection.models.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        ) : (
          <span className="flex-1 text-sm font-semibold">AI</span>
        )}
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="会話を消す"
          title="会話を消す (保存した要約は残ります)"
          disabled={turns.length === 0}
          onClick={assistant.clear}
        >
          <Trash2 />
        </Button>
      </header>

      {connection.status === "checking" && <p className="text-muted-foreground p-3 text-sm">Ollama に接続しています…</p>}
      {connection.status === "offline" && <SetupHelp onRetry={() => void assistant.connect()} />}
      {connection.status === "ready" && connection.models.length === 0 && (
        <SetupHelp modelsMissing onRetry={() => void assistant.connect()} />
      )}

      {ready && (
        <>
          <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
            {turns.length === 0 ? (
              <div className="text-muted-foreground flex flex-col gap-2 text-xs leading-relaxed">
                <p>
                  <span className="text-foreground font-medium">わかりやすく説明</span>:
                  分からない文や用語をページ上で選んでから押すと、背景も含めてかみくだいて説明します。
                </p>
                <p>
                  <span className="text-foreground font-medium">要約</span>:
                  今読んでいる章の要点をまとめます (読む前の下見や、読んだ後のおさらいに)。文を選んでいるときは、その範囲をまとめます。章の要約は保存され、次からはすぐ出ます。
                </p>
                <p>下の欄では、選んだ文 (なければ今のページ) について自由に質問できます。すべてこの Mac の中で {model} が動きます。</p>
              </div>
            ) : (
              turns.map((turn) => (
                <TurnView
                  key={turn.id}
                  turn={turn}
                  canRegenerate={!busy}
                  onRegenerate={(c) => void assistant.summarizeChapter({ documentId, chapter: c, readPage, fresh: true })}
                />
              ))
            )}
            <div ref={endRef} />
          </div>

          <div className="flex flex-col gap-2 border-t p-2">
            <div className="flex items-center gap-1.5 text-xs">
              <span className="text-muted-foreground shrink-0">対象:</span>
              {selection ? (
                <span className="bg-background flex min-w-0 flex-1 items-center gap-1 rounded-md border px-1.5 py-0.5">
                  <span className="min-w-0 flex-1 truncate" title={selection.text}>
                    “{selection.text}”
                  </span>
                  <button
                    type="button"
                    aria-label="選択を外す"
                    className="text-muted-foreground hover:text-foreground shrink-0"
                    onClick={onClearSelection}
                  >
                    <X className="size-3" />
                  </button>
                </span>
              ) : (
                <span className="text-muted-foreground min-w-0 truncate">
                  選択なし (要約は「{chapter?.title ?? "章が不明"}」、質問は {currentPage} ページ)
                </span>
              )}
            </div>
            <div className="flex gap-1">
              <Button
                variant="outline"
                size="xs"
                className="flex-1"
                disabled={busy || !selection}
                title={selection ? "選んだ文をかみくだいて説明する" : "説明してほしい文や用語をページ上で選んでください"}
                onClick={explain}
              >
                <BookOpenText />
                わかりやすく説明
              </Button>
              <Button
                variant="outline"
                size="xs"
                className="flex-1"
                disabled={busy || (!selection && !chapter)}
                title={summarizeTitle}
                onClick={summarize}
              >
                <ListCollapse />
                {selection ? "選んだ範囲を要約" : "この章を要約"}
              </Button>
            </div>
            <div className="flex items-end gap-1">
              <textarea
                aria-label="質問"
                placeholder={selection ? "選んだ文について質問…" : `${currentPage} ページについて質問…`}
                rows={2}
                className="border-input bg-background min-h-9 flex-1 resize-none rounded-md border px-2 py-1.5 text-sm"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => {
                  // Enter sends, Shift+Enter starts a new line. Enter while choosing Japanese
                  // characters (IME) only confirms them.
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    if (!busy) void ask();
                  }
                }}
              />
              {writing ? (
                <Button size="icon-sm" variant="outline" aria-label="止める" title="止める" onClick={assistant.stop}>
                  <Square />
                </Button>
              ) : (
                <Button
                  size="icon-sm"
                  aria-label="質問する"
                  title="質問する (Enter)"
                  disabled={busy || question.trim() === ""}
                  onClick={() => void ask()}
                >
                  <Send />
                </Button>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function TurnView({
  turn,
  canRegenerate,
  onRegenerate,
}: {
  turn: Turn;
  canRegenerate: boolean;
  onRegenerate: (chapter: Chapter) => void;
}) {
  const { chapter, progress } = turn;
  return (
    <div className="mb-4">
      <div className="bg-background mb-1.5 rounded-md border px-2 py-1.5 text-xs">
        <p className="font-medium">{turn.request}</p>
        {turn.excerpt && <p className="text-muted-foreground mt-0.5 line-clamp-2">{chapter ? turn.excerpt : `“${turn.excerpt}”`}</p>}
      </div>
      {progress && turn.status === "writing" && (
        <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
          <Loader2 className="size-3 animate-spin" />
          章を読んでいます… {progress.done}/{progress.total}
        </p>
      )}
      <div
        className={cn("text-sm leading-relaxed break-words whitespace-pre-wrap", turn.status === "error" && "text-destructive")}
        aria-live={turn.status === "writing" ? "polite" : undefined}
      >
        {turn.status === "error" ? turn.error : turn.answer || (turn.status === "writing" && !progress ? "…" : "")}
      </div>
      {turn.status === "stopped" && <p className="text-muted-foreground mt-1 text-xs">止めました。</p>}
      {chapter?.saved && turn.status === "done" && (
        <div className="text-muted-foreground mt-1 flex items-center gap-2 text-xs">
          <span>保存済み{chapter.model ? ` (${chapter.model})` : ""}</span>
          <Button
            variant="ghost"
            size="xs"
            disabled={!canRegenerate}
            title="この章の要約を作り直して、保存し直す"
            onClick={() => onRegenerate(chapter)}
          >
            <RefreshCw />
            作り直す
          </Button>
        </div>
      )}
    </div>
  );
}

function SetupHelp({ modelsMissing, onRetry }: { modelsMissing?: boolean; onRetry: () => void }) {
  return (
    <div className="flex flex-col gap-2 p-3 text-sm">
      {modelsMissing ? (
        <p>Ollama は動いていますが、AI モデルがまだ入っていません。ターミナルで入れてください。例:</p>
      ) : (
        <p>
          AI はこの Mac の中で <span className="font-medium">Ollama</span> を通して動きますが、
          <code className="text-xs">{OLLAMA_URL}</code> で Ollama が動いていません。ollama.com
          から入れて起動し、ターミナルでモデルを入れてください。例:
        </p>
      )}
      <code className="bg-background rounded-md border px-2 py-1 text-xs">ollama pull qwen3:8b</code>
      <Button size="xs" variant="outline" className="self-start" onClick={onRetry}>
        <RefreshCw />
        もう一度つなぐ
      </Button>
    </div>
  );
}
