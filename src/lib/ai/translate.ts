import type { ExpressionNote } from "@/lib/api/translations";

import { chatJson } from "./ollama";

const SYSTEM = [
  "You translate books into natural, easy-to-read Japanese for a Japanese reader who is learning English.",
  "Keep technical terms in their original language when Japanese readers usually do, and keep names, numbers and code as they are.",
  "Translate every sentence you are given; never merge, split, skip or explain them in the translation itself.",
].join(" ");

/** An English expression a learner may not know, explained in Japanese, as the model returns it. */
export type ModelNote = Pick<ExpressionNote, "expression" | "meaning" | "explanation">;

// Enough to cover what most pages need, few enough to stay quick to read.
const MAX_NOTES = 8;

/**
 * Translates the sentences of one paragraph into Japanese, one translation per sentence in the
 * same order, so each sentence on the page can be matched with its translation.
 * The paragraph is sent whole so each sentence is translated with its neighbors in view.
 */
export async function translateParagraph({
  model,
  sentences,
  skipThinking,
  signal,
}: {
  model: string;
  sentences: string[];
  skipThinking: boolean;
  signal: AbortSignal;
}): Promise<string[]> {
  const numbered = sentences.map((s, i) => `${i + 1}. ${readable(s)}`).join("\n");
  const parsed = (await askJson({
    model,
    skipThinking,
    signal,
    // The answer must be exactly this shape, which keeps one translation per sentence.
    format: {
      type: "object",
      properties: {
        translations: { type: "array", items: { type: "string" }, minItems: sentences.length, maxItems: sentences.length },
      },
      required: ["translations"],
    },
    content: `Translate these ${sentences.length} sentences from one paragraph into Japanese. Return JSON {"translations": [...]} with exactly ${sentences.length} strings, translation i for sentence i.\n\n${numbered}`,
  })) as { translations?: unknown };
  const raw = Array.isArray(parsed.translations) ? parsed.translations.map(String) : [];
  if (raw.length === sentences.length) return raw.map((t, i) => withoutLabel(t, i + 1, sentences[i]).trim());
  // The model did not keep one per sentence. Keep the meaning, even if the pairing is lost:
  // the whole paragraph's translation goes with its first sentence.
  return sentences.map((_, i) => (i === 0 ? raw.join("") : ""));
}

/**
 * Takes off the number a sentence was sent under, which the model sometimes repeats. A number of
 * the sentence's own ("1. Open the file", "3.14 is ...") stays.
 */
function withoutLabel(translation: string, number: number, source: string): string {
  const label = new RegExp(`^\\s*${number}\\.(?!\\d)\\s*`);
  const rest = translation.replace(label, "");
  // The sentence itself starts with this number, and it is there only once: it is its own.
  return label.test(source) && !label.test(rest) ? translation : rest;
}

/**
 * Picks out the expressions on a page that a learner around TOEIC 600 would stumble on, with
 * Japanese explanations, for study. Kept apart from translating, because writing explanations
 * takes about three times as long: the whole book is translated, but only the pages being read
 * get explanations.
 */
export async function explainExpressions({
  model,
  text,
  max = MAX_NOTES,
  skipThinking,
  signal,
}: {
  model: string;
  text: string;
  /** Fewer for less than a page: asked for many, the AI fills up with ordinary words. */
  max?: number;
  skipThinking: boolean;
  signal: AbortSignal;
}): Promise<ModelNote[]> {
  const parsed = (await askJson({
    model,
    skipThinking,
    signal,
    format: {
      type: "object",
      properties: {
        notes: {
          type: "array",
          maxItems: max,
          items: {
            type: "object",
            properties: { expression: { type: "string" }, meaning: { type: "string" }, explanation: { type: "string" } },
            required: ["expression", "meaning", "explanation"],
          },
        },
      },
      required: ["notes"],
    },
    content: [
      `List up to ${max} English expressions from the page below that a Japanese learner at about TOEIC 600 would likely not understand. Good picks: idioms, phrasal verbs (come up with, watch out for), words used in an unusual sense, and grammar that is easy to misread (whereas, inversion, a long subject).`,
      "Bad picks, never list these: ordinary noun phrases, technical terms, or anything whose meaning is plain from its words. Fewer good notes are better than many weak ones.",
      'For each: "expression" = the shortest stretch that is hard (1 to 4 words), copied exactly from the text; "meaning" in Japanese; "explanation" in Japanese, one or two sentences on the nuance or how it works. Return JSON {"notes": [...]}, an empty list when nothing is worth noting.',
      `"""\n${readable(text)}\n"""`,
    ].join("\n\n"),
  })) as { notes?: unknown };
  return Array.isArray(parsed.notes) ? parsed.notes.filter(isNote) : [];
}

function askJson(request: { model: string; skipThinking: boolean; signal: AbortSignal; format: object; content: string }) {
  return chatJson({ ...request, system: SYSTEM, temperature: 0.2 });
}

function isNote(value: unknown): value is ModelNote {
  if (typeof value !== "object" || value === null) return false;
  const { expression, meaning, explanation } = value as Record<string, unknown>;
  return typeof expression === "string" && expression.trim() !== "" && typeof meaning === "string" && typeof explanation === "string";
}

/** Words broken across lines ("transla- tion") are joined again before translating. */
export function readable(sentence: string): string {
  return sentence.replace(/(\p{Ll})- (\p{Ll})/gu, "$1$2");
}
