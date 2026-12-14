/** The ways of studying a passage with an outside AI, as buttons. */
export const STUDY_PRESETS = [
  {
    id: "explain",
    label: "解説",
    request: "これはどういうことか、何を言おうとしているのかを、初心者にも分かるように丁寧に解説してください。",
  },
  {
    id: "usage",
    label: "使われている所",
    request: "これは実際にどういうサービスやシステムで使われていますか。具体例を挙げて、なぜそこで使われるのかも説明してください。",
  },
  {
    id: "visual",
    label: "動かして理解",
    request: "仕組みを自分で動かして理解できる、インタラクティブなビジュアル (操作できるデモ) を作ってください。",
  },
  {
    id: "quiz",
    label: "理解度の問題",
    request: "私の理解度を確かめる問題を作ってください。1 問ずつ出題し、私の答えを待ってから採点と解説をしてください。",
  },
  {
    id: "interview",
    label: "面接の練習",
    request:
      "これを題材に、技術面接の想定で対話してください。あなたが面接官です。1 つずつ質問し、私の答えにフィードバックをしてから次へ進んでください。",
  },
  {
    id: "related",
    label: "関連する知識",
    request: "これと同じレベルで、ほかに知っておくべき関連する概念やアルゴリズムを挙げ、それぞれの違いと使いどころを短く説明してください。",
  },
] as const;

export type StudyPreset = (typeof STUDY_PRESETS)[number];

/** Where in which book the reader is, so the AI knows the context of the passage. */
export type ReadingContext = { bookTitle: string; chapterTitle: string | null; pageNumber: number };

/**
 * The question to send. `passage` is the selected text, or `null` when the passage goes as a
 * picture the reader pastes.
 */
export function studyPrompt(preset: StudyPreset, context: ReadingContext, passage: string | null): string {
  const where = [
    `「${context.bookTitle}」`,
    context.chapterTitle ? `の「${context.chapterTitle}」` : "",
    ` (${context.pageNumber} ページ)`,
  ].join("");
  const intro = `本${where}を読んでいます。`;
  if (passage === null) return `${intro}貼り付けた画像 (この本の一部) について質問です。\n\n${preset.request}`;
  return `${intro}次の部分について質問です。\n\n"""\n${passage}\n"""\n\n${preset.request}`;
}
