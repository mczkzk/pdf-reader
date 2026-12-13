// Talks to Ollama, an app that runs AI models on this Mac. Only this local address is used:
// nothing leaves the computer.
export const OLLAMA_URL = "http://127.0.0.1:11434";

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

/** The models installed in Ollama. Rejects when Ollama is not running. */
export async function listModels(signal?: AbortSignal): Promise<string[]> {
  const response = await fetch(`${OLLAMA_URL}/api/tags`, { signal });
  if (!response.ok) throw new Error(`Ollama answered ${response.status}`);
  const body = (await response.json()) as { models?: { name?: unknown }[] };
  return (body.models ?? []).map((m) => m.name).filter((name): name is string => typeof name === "string");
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
}: {
  model: string;
  messages: ChatMessage[];
  signal: AbortSignal;
  onText: (piece: string) => void;
}): Promise<string> {
  const response = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model, messages, stream: true }),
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
