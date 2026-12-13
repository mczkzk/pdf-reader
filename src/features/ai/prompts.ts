import type { ChatMessage } from "@/lib/ai/ollama";

export type AiAction =
  | { kind: "explain"; source: Source }
  | { kind: "translate"; source: Source }
  | { kind: "summarize"; source: Source }
  | { kind: "ask"; source: Source; question: string };

/** The text the request is about: what the reader selected, or the page on screen. */
export type Source = { kind: "selection" | "page"; text: string; pageNumber: number };

// Answers are in Japanese because the reader reads in Japanese; the books are often in English.
const SYSTEM = [
  "You are a reading assistant inside a PDF reader.",
  "Always answer in Japanese, in plain words a non-specialist can follow.",
  "Keep technical terms in their original language and add a short Japanese explanation the first time they appear.",
  "Use only the text you are given and general knowledge; say so when the text does not contain the answer.",
  "Write plain text with short paragraphs or simple '- ' lists. No tables.",
].join(" ");

const MAX_SOURCE_CHARS = 12000;

function quoted(source: Source): string {
  const text = source.text.length > MAX_SOURCE_CHARS ? `${source.text.slice(0, MAX_SOURCE_CHARS)}…` : source.text;
  const what = source.kind === "selection" ? `A passage selected on page ${source.pageNumber}` : `The text of page ${source.pageNumber}`;
  return `${what}:\n"""\n${text}\n"""`;
}

export function buildMessages(action: AiAction, history: ChatMessage[]): ChatMessage[] {
  let request: string;
  switch (action.kind) {
    case "explain":
      request = `${quoted(action.source)}\n\nExplain what this means, including the background a reader needs.`;
      break;
    case "translate":
      request = `${quoted(action.source)}\n\nTranslate this into natural Japanese. Output only the translation.`;
      break;
    case "summarize":
      request = `${quoted(action.source)}\n\nSummarize the main points in a few short bullet points.`;
      break;
    case "ask":
      request = `${quoted(action.source)}\n\nQuestion: ${action.question}`;
      break;
  }
  return [{ role: "system", content: SYSTEM }, ...history, { role: "user", content: request }];
}

/** How a request is shown in the conversation, without repeating the whole source text. */
export function describeAction(action: AiAction): string {
  const where = action.source.kind === "selection" ? "selection" : `page ${action.source.pageNumber}`;
  switch (action.kind) {
    case "explain":
      return `Explain the ${where}`;
    case "translate":
      return `Translate the ${where}`;
    case "summarize":
      return `Summarize the ${where}`;
    case "ask":
      return action.question;
  }
}
