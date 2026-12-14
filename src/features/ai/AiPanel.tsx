import { useEffect, useRef, useState } from "react";
import { BookOpenText, Languages, ListCollapse, RefreshCw, Send, Square, Trash2, X } from "lucide-react";

import { ResizablePane } from "@/components/layout/ResizablePane";
import { Button } from "@/components/ui/button";
import { OLLAMA_URL } from "@/lib/ai/ollama";
import { cn } from "@/lib/utils";

import type { Source } from "./prompts";
import type { AiAssistant, Turn } from "./useAiAssistant";
import type { PageSelection } from "./useTextSelection";

type Props = {
  assistant: AiAssistant;
  selection: PageSelection | null;
  onClearSelection: () => void;
  currentPage: number;
  /** The text of the page on screen, read when a request needs it. */
  readPage: (pageNumber: number) => Promise<string>;
  onClose: () => void;
};

/** The right pane: ask the local AI about the selected text or the page on screen. */
export function AiPanel({ assistant, selection, onClearSelection, currentPage, readPage, onClose }: Props) {
  const { connection, model, turns, writing } = assistant;
  const [question, setQuestion] = useState("");
  const [preparing, setPreparing] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  // Follow the answer as it is written.
  const lastAnswer = turns[turns.length - 1]?.answer;
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [turns.length, lastAnswer]);

  async function source(): Promise<Source | null> {
    if (selection) return { kind: "selection", text: selection.text, pageNumber: selection.pageNumber };
    setPreparing(true);
    try {
      const text = (await readPage(currentPage)).trim();
      return text === "" ? null : { kind: "page", text, pageNumber: currentPage };
    } finally {
      setPreparing(false);
    }
  }

  async function act(kind: "explain" | "translate" | "summarize") {
    const s = await source();
    if (s) void assistant.run({ kind, source: s });
  }

  async function ask() {
    const q = question.trim();
    if (q === "") return;
    const s = await source();
    if (!s) return;
    setQuestion("");
    void assistant.run({ kind: "ask", source: s, question: q });
  }

  const ready = connection.status === "ready" && model !== null;
  const busy = writing || preparing;
  const target = selection ? "selection" : `page ${currentPage}`;

  return (
    <ResizablePane
      side="right"
      storageKey="ai-panel-width"
      label="Resize AI panel"
      minWidth={280}
      maxWidth={900}
      defaultWidth={380}
    >
      <header className="flex items-center gap-2 border-b px-3 py-1.5">
        <h2 className="text-sm font-semibold">AI</h2>
        {connection.status === "ready" && connection.models.length > 0 && (
          <select
            aria-label="Model"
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
        )}
        <span className="flex-1" />
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Clear conversation"
          title="Clear conversation"
          disabled={turns.length === 0}
          onClick={assistant.clear}
        >
          <Trash2 />
        </Button>
        <Button variant="ghost" size="icon-xs" aria-label="Close AI panel" title="Close (⌘J)" onClick={onClose}>
          <X />
        </Button>
      </header>

      {connection.status === "checking" && <p className="text-muted-foreground p-3 text-sm">Connecting to Ollama…</p>}
      {connection.status === "offline" && <SetupHelp onRetry={() => void assistant.connect()} />}
      {connection.status === "ready" && connection.models.length === 0 && (
        <SetupHelp modelsMissing onRetry={() => void assistant.connect()} />
      )}

      {ready && (
        <>
          <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
            {turns.length === 0 ? (
              <p className="text-muted-foreground text-xs leading-relaxed">
                Select text on a page, or use the page on screen, then pick an action or ask a question. Everything runs
                on this Mac with {model}.
              </p>
            ) : (
              turns.map((turn) => <TurnView key={turn.id} turn={turn} />)
            )}
            <div ref={endRef} />
          </div>

          <div className="flex flex-col gap-2 border-t p-2">
            <div className="flex items-center gap-1.5 text-xs">
              <span className="text-muted-foreground shrink-0">About:</span>
              {selection ? (
                <span className="bg-background flex min-w-0 flex-1 items-center gap-1 rounded-md border px-1.5 py-0.5">
                  <span className="min-w-0 flex-1 truncate" title={selection.text}>
                    “{selection.text}”
                  </span>
                  <button
                    type="button"
                    aria-label="Use the page instead of the selection"
                    className="text-muted-foreground hover:text-foreground shrink-0"
                    onClick={onClearSelection}
                  >
                    <X className="size-3" />
                  </button>
                </span>
              ) : (
                <span>Page {currentPage}</span>
              )}
            </div>
            <div className="flex gap-1">
              <ActionButton icon={<BookOpenText />} disabled={busy} onClick={() => void act("explain")}>
                Explain
              </ActionButton>
              <ActionButton icon={<Languages />} disabled={busy} onClick={() => void act("translate")}>
                Translate
              </ActionButton>
              <ActionButton icon={<ListCollapse />} disabled={busy} onClick={() => void act("summarize")}>
                Summarize
              </ActionButton>
            </div>
            <div className="flex items-end gap-1">
              <textarea
                aria-label={`Ask about the ${target}`}
                placeholder={`Ask about the ${target}…`}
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
                <Button size="icon-sm" variant="outline" aria-label="Stop" title="Stop" onClick={assistant.stop}>
                  <Square />
                </Button>
              ) : (
                <Button
                  size="icon-sm"
                  aria-label="Ask"
                  title="Ask (Enter)"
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
    </ResizablePane>
  );
}

function ActionButton({
  icon,
  disabled,
  onClick,
  children,
}: {
  icon: React.ReactNode;
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button variant="outline" size="xs" className="flex-1" disabled={disabled} onClick={onClick}>
      {icon}
      {children}
    </Button>
  );
}

function TurnView({ turn }: { turn: Turn }) {
  return (
    <div className="mb-4">
      <div className="bg-background mb-1.5 rounded-md border px-2 py-1.5 text-xs">
        <p className="font-medium">{turn.request}</p>
        {turn.excerpt && <p className="text-muted-foreground mt-0.5 line-clamp-2">“{turn.excerpt}”</p>}
      </div>
      <div
        className={cn("text-sm leading-relaxed break-words whitespace-pre-wrap", turn.status === "error" && "text-destructive")}
        aria-live={turn.status === "writing" ? "polite" : undefined}
      >
        {turn.status === "error" ? turn.error : turn.answer || (turn.status === "writing" ? "…" : "")}
      </div>
      {turn.status === "stopped" && <p className="text-muted-foreground mt-1 text-xs">Stopped.</p>}
    </div>
  );
}

function SetupHelp({ modelsMissing, onRetry }: { modelsMissing?: boolean; onRetry: () => void }) {
  return (
    <div className="flex flex-col gap-2 p-3 text-sm">
      {modelsMissing ? (
        <p>Ollama is running, but no model is installed yet. Install one in Terminal, for example:</p>
      ) : (
        <p>
          The AI runs on this Mac through <span className="font-medium">Ollama</span>, which is not running at{" "}
          <code className="text-xs">{OLLAMA_URL}</code>. Install it from ollama.com, start it, then install a model in
          Terminal, for example:
        </p>
      )}
      <code className="bg-background rounded-md border px-2 py-1 text-xs">ollama pull qwen3:8b</code>
      <Button size="xs" variant="outline" className="self-start" onClick={onRetry}>
        <RefreshCw />
        Try again
      </Button>
    </div>
  );
}
