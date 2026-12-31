// Talks to Ollama, an app that runs AI models on this Mac. Only this local address is used:
// nothing leaves the computer. The end-to-end tests point it at a fake Ollama on another port, so
// they give the same results whether or not the real one is running.
export const OLLAMA_URL: string = import.meta.env.VITE_OLLAMA_URL ?? "http://127.0.0.1:11434";

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

/** Where the reader's choice of model is remembered. */
const MODEL_KEY = "ai-model";

/**
 * Something went wrong talking to Ollama. `kind` lets the screen say what, in the reader's
 * language, instead of showing this English message.
 */
export class OllamaError extends Error {
  constructor(
    readonly kind: "status" | "noModel" | "badAnswer",
    message: string,
  ) {
    super(message);
    this.name = "OllamaError";
  }
}

async function failed(response: Response): Promise<OllamaError> {
  const detail = await response.text().catch(() => "");
  return new OllamaError("status", `Ollama answered ${response.status}${detail ? `: ${detail}` : ""}`);
}

type ListedModel = { name?: unknown; remote_host?: unknown; remote_model?: unknown };

/**
 * A model that Ollama only passes on to a server elsewhere. A signed-in Ollama lists these next
 * to the installed ones, and using one would send the book's text off this Mac without the
 * reader having asked for it, so they are never offered.
 */
function runsElsewhere(model: ListedModel): boolean {
  if (model.remote_host || model.remote_model) return true;
  return typeof model.name === "string" && /(-|:)cloud$/.test(model.name);
}

/** The models installed in Ollama that run on this Mac. Rejects when Ollama is not running. */
export async function listModels(signal?: AbortSignal): Promise<string[]> {
  const response = await fetch(`${OLLAMA_URL}/api/tags`, { signal });
  if (!response.ok) throw await failed(response);
  const body = (await response.json()) as { models?: ListedModel[] };
  return (body.models ?? [])
    .filter((m) => !runsElsewhere(m))
    .map((m) => m.name)
    .filter((name): name is string => typeof name === "string");
}

/** The model the reader chose earlier, if any. */
export function savedModel(): string | null {
  return localStorage.getItem(MODEL_KEY);
}

export function saveModel(model: string): void {
  localStorage.setItem(MODEL_KEY, model);
}

/** The reader's chosen model if it is still installed, otherwise the first one, or `null`. */
export function pickModel(installed: string[], chosen: string | null = savedModel()): string | null {
  return chosen && installed.includes(chosen) ? chosen : (installed[0] ?? null);
}

// The answer never changes for a model, so it is asked once. A failed attempt is not kept.
const thinking = new Map<string, Promise<boolean>>();

/**
 * Whether a model "thinks" before answering, which Ollama lets callers switch off. Answering
 * right away cut the wait for the first words of a translation from about 20 seconds to under 1,
 * with no visible loss. Models that do not think may not accept the switch, so it is only sent
 * to those that do.
 */
export function canThink(model: string): Promise<boolean> {
  let answer = thinking.get(model);
  if (!answer) {
    answer = (async () => {
      const response = await fetch(`${OLLAMA_URL}/api/show`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model }),
      });
      if (!response.ok) throw await failed(response);
      const body = (await response.json()) as { capabilities?: unknown };
      return Array.isArray(body.capabilities) && body.capabilities.includes("thinking");
    })();
    thinking.set(model, answer);
    answer.catch(() => thinking.delete(model));
  }
  // Not knowing is treated as "does not think": the request then goes out without the switch.
  return answer.catch(() => false);
}

/** The model to work with, and whether to tell it not to think first. */
export type Ai = { model: string; skipThinking: boolean };

/** The model chosen in the AI column if it is still installed, otherwise the first one. */
export async function chooseModel(): Promise<Ai> {
  const model = pickModel(await listModels(AbortSignal.timeout(3000)));
  if (!model) throw new OllamaError("noModel", "no model installed");
  return { model, skipThinking: await canThink(model) };
}

function chatRequest(model: string, messages: ChatMessage[], skipThinking: boolean, extra: object): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model, messages, ...(skipThinking ? { think: false } : {}), ...extra }),
  };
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
  /** Answer right away instead of reasoning first. See `canThink`. */
  skipThinking: boolean;
}): Promise<string> {
  const response = await fetch(`${OLLAMA_URL}/api/chat`, {
    ...chatRequest(model, messages, skipThinking, { stream: true }),
    signal,
  });
  if (!response.ok || !response.body) throw await failed(response);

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
      if (chunk.error) throw new OllamaError("status", chunk.error);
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
 * Sends one question and resolves with the whole answer, without the model's reasoning.
 * `format` is a JSON schema the answer must follow (Ollama's structured output).
 */
export async function chatOnce({
  model,
  system,
  content,
  skipThinking,
  signal,
  temperature,
  format,
}: {
  model: string;
  system: string;
  content: string;
  skipThinking: boolean;
  signal: AbortSignal;
  temperature: number;
  format?: object;
}): Promise<string> {
  const messages: ChatMessage[] = [
    { role: "system", content: system },
    { role: "user", content },
  ];
  const response = await fetch(`${OLLAMA_URL}/api/chat`, {
    ...chatRequest(model, messages, skipThinking, {
      stream: false,
      ...(format ? { format } : {}),
      // Ollama reads only the first 4096 tokens by default, which would silently cut a full page.
      options: { num_ctx: CONTEXT_TOKENS, temperature },
    }),
    signal,
  });
  if (!response.ok) throw await failed(response);
  const body = (await response.json()) as { message?: { content?: string } };
  return withoutThinking(body.message?.content ?? "").trim();
}

/** Like `chatOnce` with a `format`, parsed. */
export async function chatJson(request: Parameters<typeof chatOnce>[0] & { format: object }): Promise<unknown> {
  const answer = await chatOnce(request);
  try {
    return JSON.parse(answer);
  } catch {
    throw new OllamaError("badAnswer", `the model did not answer with JSON: ${answer.slice(0, 200)}`);
  }
}

const CONTEXT_TOKENS = 8192;

/**
 * Some models write their reasoning between <think> tags before the answer. Readers only need
 * the answer; a block still being written is hidden too.
 */
export function withoutThinking(text: string): string {
  return text.replace(/<think>[\s\S]*?(<\/think>|$)/g, "").trimStart();
}
