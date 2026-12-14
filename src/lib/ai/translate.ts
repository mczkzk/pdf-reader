import { OLLAMA_URL } from "./ollama";

const SYSTEM = [
  "You translate books into natural, easy-to-read Japanese.",
  "Keep technical terms in their original language when Japanese readers usually do, and keep names, numbers and code as they are.",
  "Translate every sentence you are given; never merge, split, skip or explain them.",
].join(" ");

/**
 * Translates the sentences of one paragraph into Japanese, one translation per sentence in the
 * same order, so each sentence on the page can be matched with its translation.
 * The paragraph is sent whole so each sentence is translated with its neighbors in view.
 */
export async function translateSentences({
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
  const response = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal,
    body: JSON.stringify({
      model,
      stream: false,
      ...(skipThinking ? { think: false } : {}),
      // The answer must be exactly this shape, which keeps one translation per sentence.
      format: {
        type: "object",
        properties: {
          translations: { type: "array", items: { type: "string" }, minItems: sentences.length, maxItems: sentences.length },
        },
        required: ["translations"],
      },
      options: { temperature: 0.2 },
      messages: [
        { role: "system", content: SYSTEM },
        {
          role: "user",
          content: `Translate these ${sentences.length} sentences from one paragraph into Japanese. Return JSON {"translations": [...]} with exactly ${sentences.length} strings, translation i for sentence i.\n\n${numbered}`,
        },
      ],
    }),
  });
  if (!response.ok) throw new Error(`Ollama answered ${response.status}: ${await response.text().catch(() => "")}`);
  const body = (await response.json()) as { message?: { content?: string } };
  const parsed = JSON.parse(body.message?.content ?? "{}") as { translations?: unknown };
  const translations = Array.isArray(parsed.translations) ? parsed.translations.map(String) : [];
  if (translations.length === sentences.length) return translations.map((t) => t.replace(/^\d+\.\s*/, "").trim());
  // The model did not keep one per sentence. Keep the meaning, even if the pairing is lost:
  // the whole paragraph's translation goes with its first sentence.
  return sentences.map((_, i) => (i === 0 ? translations.join("") : ""));
}

/** Words broken across lines ("transla- tion") are joined again before translating. */
function readable(sentence: string): string {
  return sentence.replace(/(\p{Ll})- (\p{Ll})/gu, "$1$2");
}
