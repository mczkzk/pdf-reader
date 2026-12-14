import { chatOnce } from "./ollama";

const SYSTEM = [
  "You summarize parts of books for a Japanese reader.",
  "Always write in Japanese. Keep technical terms in their original language with a short Japanese gloss the first time.",
  "Use only the given text. Do not add facts that are not in it.",
].join(" ");

// About as much English text as fits comfortably in what a small model reads at once, with
// room left for the instructions and the answer.
const CHUNK_CHARS = 9000;
// The notes are Japanese, which takes about twice the room per character.
const NOTES_CHARS = 4000;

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
  onProgress?: (done: number, total: number) => void;
}): Promise<string> {
  const chunks = chunk(pages);
  const total = chunks.length === 1 ? 1 : chunks.length + 1;
  if (chunks.length === 1) {
    const summary = await ask(model, skipThinking, signal, finalRequest(title, chunks[0], "text"));
    onProgress?.(1, 1);
    return summary;
  }
  const notes: string[] = [];
  for (const [i, text] of chunks.entries()) {
    onProgress?.(i, total);
    notes.push(
      await ask(
        model,
        skipThinking,
        signal,
        `This is part ${i + 1} of ${chunks.length} of the chapter "${title}":\n"""\n${text}\n"""\n\nList its main points as short Japanese bullet points ('- '). Points only, no introduction.`,
      ),
    );
  }
  onProgress?.(chunks.length, total);
  // In a very long chapter even the notes are more than the model can read at once (the rest
  // would be cut off without a word), so they are shortened in groups until they fit.
  let material = notes;
  while (material.length > 1 && material.join("\n").length > NOTES_CHARS) {
    const shorter: string[] = [];
    for (const group of chunk(material, NOTES_CHARS)) {
      shorter.push(
        await ask(
          model,
          skipThinking,
          signal,
          `These are notes on consecutive parts of the chapter "${title}":\n"""\n${group}\n"""\n\nMerge them into at most 8 short Japanese bullet points ('- '), keeping the order. Points only.`,
        ),
      );
    }
    // Stop if a round did not make things shorter, rather than going around forever.
    if (shorter.join("\n").length >= material.join("\n").length) break;
    material = shorter;
  }
  const summary = await ask(model, skipThinking, signal, finalRequest(title, material.join("\n").slice(0, NOTES_CHARS * 2), "notes"));
  onProgress?.(total, total);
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

/** Joins pieces of text into as few chunks as possible of about `size` characters each. */
function chunk(pages: string[], size = CHUNK_CHARS): string[] {
  const chunks: string[] = [];
  let current = "";
  for (const page of pages) {
    const text = page.trim();
    if (text === "") continue;
    if (current !== "" && current.length + text.length > size) {
      chunks.push(current);
      current = "";
    }
    // A single very long piece is cut, rather than overflowing what the model can read.
    current += (current ? "\n\n" : "") + text.slice(0, size);
  }
  if (current !== "") chunks.push(current);
  return chunks.length > 0 ? chunks : [""];
}

function ask(model: string, skipThinking: boolean, signal: AbortSignal, content: string): Promise<string> {
  return chatOnce({ model, system: SYSTEM, content, skipThinking, signal, temperature: 0.3 });
}
