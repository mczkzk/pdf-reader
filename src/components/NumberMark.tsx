import { numbersAgree } from "@/lib/ai/numbers";

/** Says so after a translated sentence in which a large number did not come out as in the English. */
export function NumberMark({ source, translation }: { source: string; translation: string }) {
  if (numbersAgree(source, translation)) return null;
  return <span className="mx-1 text-xs text-amber-700 select-none dark:text-amber-400">(数字は原文で確認)</span>;
}
