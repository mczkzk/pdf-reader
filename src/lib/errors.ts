import { OllamaError } from "@/lib/ai/ollama";

/**
 * What to show the reader when something fails, in Japanese.
 * Errors from the Rust side arrive as a ready-made Japanese sentence (src-tauri/src/error.rs).
 * Errors raised in the browser are English and meant for developers, so the known ones are put
 * into the reader's words here, and the rest keep their original text as a detail.
 */
export function readerMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof OllamaError) {
    switch (error.kind) {
      case "noModel":
        return "Ollama に AI モデルが入っていません。";
      case "badAnswer":
        return "AI の返事を読み取れませんでした。もう一度試してください。";
      case "status":
        return `Ollama がエラーを返しました: ${error.message}`;
    }
  }
  if (error instanceof Error) {
    if (error.name === "TimeoutError") return "時間がかかりすぎたため、中断しました。";
    // What browsers throw when a request cannot reach its server. Ollama is the only server.
    if (error instanceof TypeError && /load failed|failed to fetch|networkerror/i.test(error.message)) {
      return "Ollama に接続できませんでした。起動しているか確かめてください。";
    }
    return `うまくいきませんでした: ${error.message}`;
  }
  return `うまくいきませんでした: ${String(error)}`;
}
