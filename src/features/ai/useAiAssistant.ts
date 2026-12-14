import { useCallback, useEffect, useRef, useState } from "react";

import { canThink, chat, listModels, pickModel, saveModel, savedModel, withoutThinking, type ChatMessage } from "@/lib/ai/ollama";
import { readerMessage } from "@/lib/errors";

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

// Earlier questions and answers sent along with a new question, so follow-ups make sense.
// Kept short: each one may carry a whole page of text.
const HISTORY_MESSAGES = 6;

type TurnWork = (tools: {
  model: string;
  skipThinking: boolean;
  signal: AbortSignal;
  update: (change: Partial<Turn>) => void;
}) => Promise<Partial<Turn>>;

export function useAiAssistant() {
  const [connection, setConnection] = useState<Connection>({ status: "checking" });
  const [model, setModelState] = useState<string | null>(savedModel);
  const [turns, setTurns] = useState<Turn[]>([]);
  const history = useRef<ChatMessage[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const nextId = useRef(1);

  const connect = useCallback(async () => {
    setConnection({ status: "checking" });
    try {
      const models = await listModels(AbortSignal.timeout(3000));
      setConnection({ status: "ready", models });
      setModelState((current) => pickModel(models, current));
    } catch {
      setConnection({ status: "offline" });
    }
  }, []);

  useEffect(() => {
    void connect();
  }, [connect]);

  const setModel = useCallback((name: string) => {
    saveModel(name);
    setModelState(name);
  }, []);

  /**
   * Adds a turn to the conversation and runs `work` for it: one at a time, stoppable, and with
   * failures shown in the turn. `work` resolves with what the finished turn should show.
   */
  const startTurn = useCallback(
    async (turn: Pick<Turn, "request" | "excerpt">, work: TurnWork) => {
      if (!model || abortRef.current) return;
      const id = nextId.current++;
      const update = (change: Partial<Turn>) =>
        setTurns((list) => list.map((t) => (t.id === id ? { ...t, ...change } : t)));
      setTurns((list) => [...list, { ...turn, id, answer: "", status: "writing" }]);

      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const skipThinking = await canThink(model);
        update({ ...(await work({ model, skipThinking, signal: controller.signal, update })), status: "done" });
      } catch (e) {
        if (controller.signal.aborted) update({ status: "stopped" });
        else update({ status: "error", error: readerMessage(e) });
      } finally {
        abortRef.current = null;
      }
    },
    [model],
  );

  const run = useCallback(
    (action: AiAction) =>
      startTurn(
        {
          request: describeAction(action),
          excerpt: (action.source.selection?.text ?? action.source.pageText).slice(0, 120),
        },
        async ({ model, skipThinking, signal, update }) => {
          const messages = buildMessages(action, history.current.slice(-HISTORY_MESSAGES));
          let raw = "";
          const answer = withoutThinking(
            await chat({
              model,
              messages,
              signal,
              skipThinking,
              onText: (piece) => {
                raw += piece;
                update({ answer: withoutThinking(raw) });
              },
            }),
          );
          history.current.push(messages[messages.length - 1], { role: "assistant", content: answer });
          return { answer };
        },
      ),
    [startTurn],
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
