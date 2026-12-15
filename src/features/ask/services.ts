import { Image } from "@tauri-apps/api/image";
import { writeImage, writeText } from "@tauri-apps/plugin-clipboard-manager";
import { openUrl } from "@tauri-apps/plugin-opener";

import { copyPagePictures, type PagePicture } from "@/lib/api/pagePictures";

/** A picture of part of a page, as raw pixels (red, green, blue, opacity for each). */
export type Capture = { pageNumber: number; width: number; height: number; rgba: Uint8ClampedArray; previewUrl: string };

// About as many pictures as a chat takes in one message.
export const MAX_PICTURES = 10;

/** What the reader still has to do after the AI has been opened. */
export type AskOutcome = {
  hint: string;
  /** What to do in order, when it is more than one thing. */
  steps?: string[];
  /** The question, to copy by hand. */
  promptToCopy: string;
  /** Set when the question is not typed in for the reader: copying it is then a needed step. */
  questionNeedsPasting?: boolean;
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
// Claude's has been reported broken at times.
// Gemini has no such link (confirmed on Google's developer forum, November 2026). Copying the
// question together with the pictures was tried: Gemini takes only the pictures from such a
// paste. So there the reader pastes twice, the pictures first, then the question.
function inBrowser(id: string, label: string, linkFor: (question: string) => string, takesQuestion: boolean): Service {
  return {
    id,
    label,
    async ask(prompt, attachment) {
      if (attachment.capture) await copyCapture(attachment.capture);
      else await copyPagePictures(await attachment.pictures());
      await openUrl(linkFor(inLink(prompt)));
      return takesQuestion
        ? { hint: `${label} を開きました。質問文は入力済みです。⌘V で画像を貼って送信してください。`, promptToCopy: prompt }
        : {
            hint: `${label} を開きました。${label} は質問文を自動で入れられないので、2 回貼ります。`,
            steps: ["⌘V で画像を貼る", "下の「質問文をコピー」を押す", "もう一度 ⌘V で質問文を貼って送信"],
            promptToCopy: prompt,
            questionNeedsPasting: true,
          };
    },
  };
}

/** Copies one picture, as a picture. */
async function copyCapture(capture: Capture): Promise<void> {
  const image = await Image.new(new Uint8Array(capture.rgba.buffer), capture.width, capture.height);
  try {
    await writeImage(image);
  } finally {
    // The picture is held outside the page (several megabytes each) until it is let go.
    await image.close().catch(() => undefined);
  }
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
