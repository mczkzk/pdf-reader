import { translateWithMac } from "@/lib/api/macTranslation";

import { numbersAgree, withJapaneseNumbers } from "./numbers";
import { chooseModel, type Ai } from "./ollama";
import { readable, translateParagraph } from "./translate";

/** Saved as the "model" of a translation made by the Mac. */
export const MAC = "macOS";

/**
 * Translates the sentences of one paragraph, one translation per sentence, with the Mac's own
 * translation. The local AI, several times slower, is only asked where the Mac cannot translate
 * or got a large number wrong. A number no one got right stays wrong: `numbersAgree` tells.
 * `known`: the AI to use, if it was looked up already.
 */
export async function translateFast(
  sentences: string[],
  signal: AbortSignal,
  known?: Ai | null,
): Promise<{ translations: string[]; model: string }> {
  const plain = sentences.map(readable);
  const translations = await translateWithMac(plain.map(withJapaneseNumbers));
  // The Mac cannot be interrupted, so what is no longer wanted is dropped here.
  signal.throwIfAborted();
  if (translations === null) {
    const ai = known ?? (await chooseModel());
    return { translations: await translateParagraph({ ...ai, sentences, signal }), model: ai.model };
  }

  const retry = async (translate: (sentences: string[]) => Promise<string[] | null>) => {
    const wrong = plain.flatMap((sentence, i) => (numbersAgree(sentence, translations[i]) ? [] : [i]));
    if (wrong.length === 0 || signal.aborted) return;
    const again = await translate(wrong.map((i) => plain[i]));
    wrong.forEach((i, j) => {
      const better = again?.[j];
      if (better && numbersAgree(plain[i], better)) translations[i] = better;
    });
  };
  // As they were written: it is seldom the same sentences that go wrong both ways.
  await retry(translateWithMac);
  try {
    await retry(async (wrong) => translateParagraph({ ...(known ?? (await chooseModel())), sentences: wrong, signal }));
  } catch (e) {
    // The rest of the translation is good, and the Mac's needs no AI to be installed.
    if (!signal.aborted) console.error("Could not check a number with the AI", e);
  }
  signal.throwIfAborted();
  return { translations, model: MAC };
}
