import { Image } from "@tauri-apps/api/image";
import { writeImage, writeText } from "@tauri-apps/plugin-clipboard-manager";
import { openUrl } from "@tauri-apps/plugin-opener";

import { copyPagePictures, type PagePicture } from "@/lib/api/pagePictures";

/** A picture of part of a page, as raw pixels (red, green, blue, opacity for each). */
export type Capture = { pageNumber: number; width: number; height: number; rgba: Uint8ClampedArray; previewUrl: string };

/** What the reader still has to do after the AI has been opened. */
export type AskOutcome = {
  hint: string;
  /** The question, to copy by hand if it did not arrive with the link. */
  promptToCopy: string;
};

/**
 * What the reader pastes after the service opens. `capture` is set when it is a single picture
 * already at hand; `pictures` gives PNG files of the same, made when they are needed.
 */
export type Attachment = { capture: Capture | null; pictures: () => Promise<PagePicture[]> };

type Service = {
  id: string;
  label: string;
  /** Copies the attachment and opens the service with the question. */
  ask: (prompt: string, attachment: Attachment) => Promise<AskOutcome>;
};

// Long questions make links too long to open. More than this is cut.
const MAX_LINK_CHARS = 6000;
const inLink = (prompt: string) => encodeURIComponent(prompt.slice(0, MAX_LINK_CHARS));

// Each service is opened in the browser, with the pictures copied for the reader to paste.
// Where the service takes a question in the link (`?q=`), it arrives typed in but not sent.
// These links are not promised by the services: ChatGPT's was seen working in December 2026;
// Claude's has been reported broken at times. Gemini has none (confirmed on Google's developer
// forum, November 2026), so there the question is copied together with the pictures, for one
// paste to bring both. The question can always be copied by hand as well.
function inBrowser(id: string, label: string, linkFor: (question: string) => string, takesQuestion: boolean): Service {
  return {
    id,
    label,
    async ask(prompt, attachment) {
      if (!takesQuestion) await copyPagePictures(await attachment.pictures(), prompt);
      else if (attachment.capture) await copyCapture(attachment.capture);
      else await copyPagePictures(await attachment.pictures());
      await openUrl(linkFor(inLink(prompt)));
      return {
        hint: takesQuestion
          ? `${label} を開きました。質問文は入力済みです。⌘V で画像を貼って送信してください。`
          : `${label} を開きました。⌘V で画像と質問文を貼って送信してください。質問文が入らなかったときは、下の「質問文をコピー」で貼り直せます。`,
        promptToCopy: prompt,
      };
    },
  };
}

/** Copies one picture, as a picture. */
async function copyCapture(capture: Capture): Promise<void> {
  await writeImage(await Image.new(new Uint8Array(capture.rgba.buffer), capture.width, capture.height));
}

// The first one is the default.
export const SERVICES: Service[] = [
  inBrowser("chatgpt", "ChatGPT", (q) => `https://chatgpt.com/?q=${q}`, true),
  inBrowser("claude", "Claude", (q) => `https://claude.ai/new?q=${q}`, true),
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
