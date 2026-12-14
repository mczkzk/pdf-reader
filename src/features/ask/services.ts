import { Image } from "@tauri-apps/api/image";
import { writeImage, writeText } from "@tauri-apps/plugin-clipboard-manager";
import { openUrl } from "@tauri-apps/plugin-opener";

/** A picture of part of a page, as raw pixels (red, green, blue, opacity for each). */
export type Capture = { pageNumber: number; width: number; height: number; rgba: Uint8ClampedArray; previewUrl: string };

/** What the reader still has to do after the AI has been opened. */
export type AskOutcome = {
  hint: string;
  /** The question, to copy by hand if it did not arrive with the link. */
  promptToCopy: string;
};

type Service = {
  id: string;
  label: string;
  /** Opens the service with the question, and the picture if there is one. */
  ask: (prompt: string, capture: Capture | null) => Promise<AskOutcome>;
};

// Long passages make links too long to open. More than this is cut; the reader can paste more.
const MAX_LINK_CHARS = 6000;
const inLink = (prompt: string) => encodeURIComponent(prompt.slice(0, MAX_LINK_CHARS));

async function copyImage(capture: Capture): Promise<void> {
  await writeImage(await Image.new(new Uint8Array(capture.rgba.buffer), capture.width, capture.height));
}

// Each service is opened in the browser with the question typed in (not sent), so the reader
// can paste the picture and add to the question before sending. The `?q=` links are not promised
// by the services: ChatGPT's was seen working in December 2026; Claude's has been reported broken
// at times. So the question can always be copied by hand as well.
function inBrowser(id: string, label: string, linkFor: (question: string) => string, takesQuestion: boolean): Service {
  return {
    id,
    label,
    async ask(prompt, capture) {
      // The clipboard holds one thing: the picture if there is one, else the question as a spare.
      if (capture) await copyImage(capture);
      else await writeText(prompt);
      await openUrl(linkFor(inLink(prompt)));
      const paste = capture ? "⌘V で画像を貼って送信してください。" : "そのまま送信してください。";
      return {
        hint: takesQuestion
          ? `${label} を開きました。質問文は入力済みです。${paste}`
          : capture
            ? `${label} を開きました。⌘V で画像を貼ったあと、下のボタンで質問文をコピーして貼ってください。`
            : `${label} を開きました。質問文をコピーしてあります。⌘V で貼って送信してください。`,
        promptToCopy: prompt,
      };
    },
  };
}

// The first one is the default.
export const SERVICES: Service[] = [
  inBrowser("chatgpt", "ChatGPT", (q) => `https://chatgpt.com/?q=${q}`, true),
  inBrowser("claude", "Claude", (q) => `https://claude.ai/new?q=${q}`, true),
  // Gemini has no way to receive a question with the link, so everything is pasted.
  inBrowser("gemini", "Gemini", () => "https://gemini.google.com/app", false),
];

const SERVICE_KEY = "ask-service";

export function savedService(): Service {
  return SERVICES.find((s) => s.id === localStorage.getItem(SERVICE_KEY)) ?? SERVICES[0];
}

export function saveService(id: string): void {
  localStorage.setItem(SERVICE_KEY, id);
}

export function copyPrompt(prompt: string): Promise<void> {
  return writeText(prompt);
}
