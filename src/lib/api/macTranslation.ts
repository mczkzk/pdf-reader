import { call } from "./commands";

/**
 * Translates English sentences with the Mac's own translation, one by one. `null` when this Mac
 * cannot (too old, or the languages were never downloaded).
 */
export function translateWithMac(sentences: string[]): Promise<string[] | null> {
  return call("translate_with_mac", { sentences });
}

export async function macCanTranslate(): Promise<boolean> {
  return (await translateWithMac([])) !== null;
}
