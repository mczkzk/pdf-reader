import { useCallback, useEffect, useRef, useState } from "react";

import { canThink, chat, listModels, withoutThinking, type ChatMessage } from "@/lib/ai/ollama";
import { summarizeChapter as writeChapterSummary } from "@/lib/ai/summarize";
import { getSummary, saveSummary } from "@/lib/api/summaries";
import type { Chapter } from "@/lib/pdf/outline";

import { buildMessages, describeAction, type AiAction } from "./prompts";

export type Turn = {
  id: number;
  request: string;
  /** The start of the text the request was about, to show what was asked. */
  excerpt: string | null;
  answer: string;
  status: "writing" | "done" | "stopped" | "error";
  error?: string;
  /** Set for a chapter summary, which is saved and can be written again. */
  chapter?: Chapter & { saved: boolean; model?: string };
  /** Steps done while a chapter summary is being written. */
  progress?: { done: number; total: number };
};

type Connection = { status: "checking" } | { status: "offline" } | { status: "ready"; models: string[] };

const MODEL_KEY = "ai-model";
// Earlier questions and answers sent along with a new question, so follow-ups make sense.
// Kept short: each one may carry a whole page of text.
const HISTORY_MESSAGES = 6;

export function useAiAssistant() {
  const [connection, setConnection] = useState<Connection>({ status: "checking" });
  const [model, setModelState] = useState<string | null>(() => localStorage.getItem(MODEL_KEY));
  const [turns, setTurns] = useState<Turn[]>([]);
  const history = useRef<ChatMessage[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const nextId = useRef(1);
  // Asked once per model, since it never changes for a model.
  const thinkingModels = useRef(new Map<string, boolean>());

  const connect = useCallback(async () => {
    setConnection({ status: "checking" });
    try {
      const models = await listModels(AbortSignal.timeout(3000));
      setConnection({ status: "ready", models });
      // Keep the saved choice if it is still installed; otherwise take the first model.
      setModelState((current) => (current && models.includes(current) ? current : (models[0] ?? null)));
    } catch {
      setConnection({ status: "offline" });
    }
  }, []);

  useEffect(() => {
    void connect();
  }, [connect]);

  const setModel = useCallback((name: string) => {
    localStorage.setItem(MODEL_KEY, name);
    setModelState(name);
  }, []);

  const updateTurn = (id: number, change: Partial<Turn>) =>
    setTurns((list) => list.map((t) => (t.id === id ? { ...t, ...change } : t)));

  const run = useCallback(
    async (action: AiAction) => {
      if (!model || abortRef.current) return;
      const id = nextId.current++;
      const excerpt = action.source.text.slice(0, 120);
      setTurns((list) => [...list, { id, request: describeAction(action), excerpt, answer: "", status: "writing" }]);

      const messages = buildMessages(action, history.current.slice(-HISTORY_MESSAGES));
      const controller = new AbortController();
      abortRef.current = controller;
      let raw = "";
      try {
        if (!thinkingModels.current.has(model)) {
          thinkingModels.current.set(model, await canThink(model).catch(() => false));
        }
        const answer = await chat({
          model,
          messages,
          signal: controller.signal,
          skipThinking: thinkingModels.current.get(model) ?? false,
          onText: (piece) => {
            raw += piece;
            updateTurn(id, { answer: withoutThinking(raw) });
          },
        });
        updateTurn(id, { answer: withoutThinking(answer), status: "done" });
        history.current.push(messages[messages.length - 1], { role: "assistant", content: withoutThinking(answer) });
      } catch (e) {
        if (controller.signal.aborted) updateTurn(id, { status: "stopped" });
        else updateTurn(id, { status: "error", error: String(e) });
      } finally {
        abortRef.current = null;
      }
    },
    [model],
  );

  /**
   * Shows the saved summary of a chapter, or writes one (and saves it). `fresh` writes it again.
   * The summary also joins the conversation, so follow-up questions can refer to it.
   */
  const summarizeChapter = useCallback(
    async ({
      documentId,
      chapter,
      readPage,
      fresh,
    }: {
      documentId: number;
      chapter: Chapter;
      readPage: (pageNumber: number) => Promise<string>;
      fresh: boolean;
    }) => {
      if (!model || abortRef.current) return;
      const id = nextId.current++;
      const request = `この章を要約: ${chapter.title}`;
      setTurns((list) => [
        ...list,
        { id, request, excerpt: `p.${chapter.firstPage}–${chapter.lastPage}`, answer: "", status: "writing", chapter: { ...chapter, saved: false } },
      ]);
      const remember = (text: string) =>
        history.current.push(
          { role: "user", content: `Summarize the chapter "${chapter.title}" (pages ${chapter.firstPage}-${chapter.lastPage}).` },
          { role: "assistant", content: text },
        );

      const controller = new AbortController();
      abortRef.current = controller;
      try {
        if (!fresh) {
          const saved = await getSummary(documentId, chapter.firstPage, chapter.lastPage);
          if (saved) {
            updateTurn(id, { answer: saved.text, status: "done", chapter: { ...chapter, saved: true, model: saved.model } });
            remember(saved.text);
            return;
          }
        }
        if (!thinkingModels.current.has(model)) {
          thinkingModels.current.set(model, await canThink(model).catch(() => false));
        }
        const pageNumbers = Array.from({ length: chapter.lastPage - chapter.firstPage + 1 }, (_, i) => chapter.firstPage + i);
        const pages = await Promise.all(pageNumbers.map(readPage));
        const text = await writeChapterSummary({
          model,
          title: chapter.title,
          pages,
          skipThinking: thinkingModels.current.get(model) ?? false,
          signal: controller.signal,
          onProgress: (done, total) => updateTurn(id, { progress: { done, total } }),
        });
        await saveSummary(documentId, { ...chapter, model, text });
        updateTurn(id, { answer: text, status: "done", progress: undefined, chapter: { ...chapter, saved: true, model } });
        remember(text);
      } catch (e) {
        if (controller.signal.aborted) updateTurn(id, { status: "stopped", progress: undefined });
        else updateTurn(id, { status: "error", error: String(e), progress: undefined });
      } finally {
        abortRef.current = null;
      }
    },
    [model],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);

  const clear = useCallback(() => {
    abortRef.current?.abort();
    history.current = [];
    setTurns([]);
  }, []);

  const writing = turns.some((t) => t.status === "writing");

  return { connection, connect, model, setModel, turns, writing, run, summarizeChapter, stop, clear };
}

export type AiAssistant = ReturnType<typeof useAiAssistant>;
