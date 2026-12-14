// Talks to Ollama, an app that runs AI models on this Mac. Only this local address is used:
// nothing leaves the computer. The end-to-end tests point it at a fake Ollama on another port, so
// they give the same results whether or not the real one is running.
export const OLLAMA_URL: string = import.meta.env.VITE_OLLAMA_URL ?? "http://127.0.0.1:11434";

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

/** The models installed in Ollama. Rejects when Ollama is not running. */
export async function listModels(signal?: AbortSignal): Promise<string[]> {
  const response = await fetch(`${OLLAMA_URL}/api/tags`, { signal });
  if (!response.ok) throw new Error(`Ollama answered ${response.status}`);
  const body = (await response.json()) as { models?: { name?: unknown }[] };
  return (body.models ?? []).map((m) => m.name).filter((name): name is string => typeof name === "string");
}

/** Whether a model "thinks" before answering, which Ollama lets callers switch off. */
export async function canThink(model: string): Promise<boolean> {
  const response = await fetch(`${OLLAMA_URL}/api/show`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model }),
  });
  if (!response.ok) return false;
  const body = (await response.json()) as { capabilities?: unknown };
  return Array.isArray(body.capabilities) && body.capabilities.includes("thinking");
}

/**
 * Sends a conversation and calls `onText` with each piece of the answer as it is written.
 * Resolves with the whole answer. Abort with `signal` to stop early.
 */
export async function chat({
  model,
  messages,
  signal,
  onText,
  skipThinking,
}: {
  model: string;
  messages: ChatMessage[];
  signal: AbortSignal;
  onText: (piece: string) => void;
  /**
   * Answer right away instead of reasoning first. For models that think, this cut the wait for
   * the first words of a translation from about 20 seconds to under 1, with no visible loss.
   * Only send it to models that think; others may not accept it.
   */
  skipThinking: boolean;
}): Promise<string> {
  const response = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model, messages, stream: true, ...(skipThinking ? { think: false } : {}) }),
    signal,
  });
  if (!response.ok || !response.body) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Ollama answered ${response.status}${detail ? `: ${detail}` : ""}`);
  }

  // The answer arrives as one JSON object per line, each with the next piece of text.
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffered = "";
  let answer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffered += value;
    const lines = buffered.split("\n");
    buffered = lines.pop() ?? "";
    for (const line of lines) {
      if (line.trim() === "") continue;
      const chunk = JSON.parse(line) as { message?: { content?: string }; error?: string };
      if (chunk.error) throw new Error(chunk.error);
      const piece = chunk.message?.content ?? "";
      if (piece) {
        answer += piece;
        onText(piece);
      }
    }
  }
  return answer;
}

/**
 * Some models write their reasoning between <think> tags before the answer. Readers only need
 * the answer; a block still being written is hidden too.
 */
export function withoutThinking(text: string): string {
  return text.replace(/<think>[\s\S]*?(<\/think>|$)/g, "").trimStart();
}
