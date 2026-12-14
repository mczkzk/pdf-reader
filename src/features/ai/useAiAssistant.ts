import { useCallback, useEffect, useRef, useState } from "react";

import { canThink, chat, listModels, withoutThinking, type ChatMessage } from "@/lib/ai/ollama";

import { buildMessages, describeAction, type AiAction } from "./prompts";

export type Turn = {
  id: number;
  request: string;
  /** The start of the text the request was about, to show what was asked. */
  excerpt: string | null;
  answer: string;
  status: "writing" | "done" | "stopped" | "error";
  error?: string;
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

  const stop = useCallback(() => abortRef.current?.abort(), []);

  const clear = useCallback(() => {
    abortRef.current?.abort();
    history.current = [];
    setTurns([]);
  }, []);

  const writing = turns.some((t) => t.status === "writing");

  return { connection, connect, model, setModel, turns, writing, run, stop, clear };
}

export type AiAssistant = ReturnType<typeof useAiAssistant>;
