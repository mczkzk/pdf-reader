import { OLLAMA_URL } from "./ollama";

const SYSTEM = [
  "You summarize parts of books for a Japanese reader.",
  "Always write in Japanese. Keep technical terms in their original language with a short Japanese gloss the first time.",
  "Use only the given text. Do not add facts that are not in it.",
].join(" ");

// About as much English text as fits comfortably in what a small model reads at once, with
// room left for the instructions and the answer.
const CHUNK_CHARS = 9000;
const CONTEXT_TOKENS = 8192;

/**
 * Summarizes a chapter. A chapter is usually longer than the model can read at once, so its
 * pages are summarized a few at a time, then those notes are combined into one summary.
 * `onProgress` reports how many of the steps are done.
 */
export async function summarizeChapter({
  model,
  title,
  pages,
  skipThinking,
  signal,
  onProgress,
}: {
  model: string;
  title: string;
  pages: string[];
  skipThinking: boolean;
  signal: AbortSignal;
  onProgress: (done: number, total: number) => void;
}): Promise<string> {
  const chunks = chunk(pages);
  const total = chunks.length === 1 ? 1 : chunks.length + 1;
  if (chunks.length === 1) {
    const summary = await ask(model, skipThinking, signal, finalRequest(title, chunks[0], "text"));
    onProgress(1, 1);
    return summary;
  }
  const notes: string[] = [];
  for (const [i, text] of chunks.entries()) {
    onProgress(i, total);
    notes.push(
      await ask(
        model,
        skipThinking,
        signal,
        `This is part ${i + 1} of ${chunks.length} of the chapter "${title}":\n"""\n${text}\n"""\n\nList its main points as short Japanese bullet points ('- '). Points only, no introduction.`,
      ),
    );
  }
  onProgress(chunks.length, total);
  const summary = await ask(model, skipThinking, signal, finalRequest(title, notes.join("\n"), "notes"));
  onProgress(total, total);
  return summary;
}

function finalRequest(title: string, material: string, kind: "text" | "notes"): string {
  const what = kind === "text" ? "the text of the chapter" : "notes taken on each part of the chapter, in order";
  return [
    `Below is ${what} "${title}".`,
    `"""\n${material}\n"""`,
    "Write a summary of the whole chapter in Japanese:",
    "1. Two or three sentences on what the chapter is about and why it matters.",
    "2. Then the key points as '- ' bullet points, in the order the chapter covers them (at most 8).",
    "Plain text only, no headings or tables.",
  ].join("\n\n");
}

function chunk(pages: string[]): string[] {
  const chunks: string[] = [];
  let current = "";
  for (const page of pages) {
    const text = page.trim();
    if (text === "") continue;
    if (current !== "" && current.length + text.length > CHUNK_CHARS) {
      chunks.push(current);
      current = "";
    }
    // A single very long page is cut, rather than overflowing what the model can read.
    current += (current ? "\n\n" : "") + text.slice(0, CHUNK_CHARS);
  }
  if (current !== "") chunks.push(current);
  return chunks.length > 0 ? chunks : [""];
}

async function ask(model: string, skipThinking: boolean, signal: AbortSignal, content: string): Promise<string> {
  const response = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal,
    body: JSON.stringify({
      model,
      stream: false,
      ...(skipThinking ? { think: false } : {}),
      // Ollama reads only the first 4096 tokens by default, which would silently cut the text.
      options: { num_ctx: CONTEXT_TOKENS, temperature: 0.3 },
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content },
      ],
    }),
  });
  if (!response.ok) throw new Error(`Ollama answered ${response.status}: ${await response.text().catch(() => "")}`);
  const body = (await response.json()) as { message?: { content?: string } };
  return (body.message?.content ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
}
