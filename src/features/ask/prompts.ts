/**
 * The ways of studying a passage with an outside AI, as buttons. Kept general, so they fit any
 * kind of book; the reader adds anything specific in the chat itself.
 */
export const STUDY_PRESETS = [
  {
    id: "explain",
    label: "解説",
    request: "これはどういうことか、何を言おうとしているのかを、初心者にも分かるように丁寧に解説してください。",
  },
  {
    id: "summary",
    label: "要約",
    request: "要点を短くまとめてください。まず一言で結論を述べ、そのあと重要な点を箇条書きにしてください。",
  },
  {
    id: "example",
    label: "具体例",
    request: "身近な具体例やたとえを使って説明してください。実際にどんな場面で使われるのかも教えてください。",
  },
  {
    id: "visual",
    label: "図解",
    request: "仕組みが目で見て分かるように図解してください。できれば、自分で動かして確かめられるインタラクティブなビジュアルにしてください。",
  },
  {
    id: "quiz",
    label: "クイズ",
    request: "私の理解度を確かめる問題を作ってください。1 問ずつ出題し、私の答えを待ってから採点と解説をしてください。",
  },
  {
    id: "more",
    label: "深掘り",
    request: "この内容をより深く理解するために、背景や前提となる知識、あわせて知っておくべき関連事項を教えてください。",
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
