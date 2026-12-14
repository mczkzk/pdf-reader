import type { ChatMessage } from "@/lib/ai/ollama";

// Translation has its own column, chapters are summarized by `summarizeChapter`, and studying a
// passage in depth goes to an outside AI, so the conversation only answers questions.
export type AiAction = { kind: "ask"; source: Source; question: string };

/**
 * What a question is about: the page, and the part of it the reader selected, if any. The page
 * always goes along, because a question about a few selected words ("what does this refer to?")
 * can only be answered from what is around them.
 */
export type Source = { pageNumber: number; pageText: string; selection: { text: string; around: string | null } | null };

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
  const pageText =
    source.pageText.length > MAX_SOURCE_CHARS ? `${source.pageText.slice(0, MAX_SOURCE_CHARS)}…` : source.pageText;
  const page = `The text of page ${source.pageNumber}:\n"""\n${pageText}\n"""`;
  if (!source.selection) return page;
  const { text, around } = source.selection;
  const selected = around
    ? `On that page the reader selected the part between 【 and 】 in this passage:\n"""\n${around}\n"""`
    : `On that page the reader selected:\n"""\n${text}\n"""`;
  return `${page}\n\n${selected}\nThe question is about the selected part. Answer briefly and to the point.`;
}

export function buildMessages(action: AiAction, history: ChatMessage[]): ChatMessage[] {
  let request: string;
  switch (action.kind) {
    case "ask":
      request = `${quoted(action.source)}\n\nQuestion: ${action.question}`;
      break;
  }
  return [{ role: "system", content: SYSTEM }, ...history, { role: "user", content: request }];
}

/** How a request is shown in the conversation, without repeating the whole source text. */
export function describeAction(action: AiAction): string {
  switch (action.kind) {
    case "ask":
      return action.question;
  }
}
