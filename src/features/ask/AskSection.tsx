import { useState } from "react";
import { Copy, File, Files, ScanSearch, Send, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { readerMessage } from "@/lib/errors";
import { useRememberedToggle } from "@/lib/useRememberedToggle";
import { clamp, cn } from "@/lib/utils";

import { captureAsPng, captureWholePage } from "./capture";
import { studyPrompt, type Passage } from "./prompts";
import { copyPrompt, saveService, savedService, SERVICES, type AskOutcome, type Attachment, type Capture } from "./services";

type Props = {
  currentPage: number;
  pageCount: number;
  /** A part of a page framed with the capture tool, which then is what is asked about. */
  capture: Capture | null;
  onClearCapture: () => void;
  /** Switches to the tool that frames part of a page. */
  onStartCapture: () => void;
  /** A page as PNG bytes, drawn for the purpose: for pages that are not on screen. */
  pagePicture: (pageNumber: number) => Promise<Uint8Array>;
  bookTitle: string;
  /** The table of contents entry a page belongs to. */
  chapterTitleAt: (pageNumber: number) => string | null;
};

// About as many pictures as a chat takes in one message.
const MAX_PAGES = 10;

/**
 * Hands part of the book to an outside AI (ChatGPT, Claude, Gemini) with a ready-made request
 * for an explanation. The AI on this Mac is too slow and too plain for studying in depth: these
 * services answer fast, read pictures, and can build things to interact with. Nothing leaves the
 * Mac until the reader presses the button here.
 *
 * Everything goes as pictures, so figures and formulas come along: the page on screen (nothing
 * to select), a framed part of a page, or several pages as one picture each. Several pages are
 * not joined into one picture, because the services shrink a tall picture until it cannot be read.
 */
/**
 * The canvas of a page, once the page is drawn on it. Right after a page turn the canvas is
 * there but still holds the page before (or half of the new one), which would go out under
 * the new page's number. `null` if it does not get drawn within a few seconds.
 */
async function drawnCanvas(pageNumber: number): Promise<HTMLCanvasElement | null> {
  for (let waited = 0; waited < 5000; waited += 50) {
    const canvas = document.querySelector<HTMLCanvasElement>(`main [data-page="${pageNumber}"] canvas`);
    if (canvas?.dataset.drawn === String(pageNumber)) return canvas;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return null;
}

export function AskSection({
  currentPage,
  pageCount,
  capture,
  onClearCapture,
  onStartCapture,
  pagePicture,
  bookTitle,
  chapterTitleAt,
}: Props) {
  const [serviceId, setServiceId] = useState(() => savedService().id);
  const [outcome, setOutcome] = useState<(Partial<AskOutcome> & { hint: string; failed?: boolean }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [withVisual, toggleVisual] = useRememberedToggle("ask-with-visual", true);
  const [several, setSeveral] = useState(false);
  // Counted from the page on screen, so the range follows the reader until they type a start.
  // Two pages to start with: the page on screen and the next.
  const [extraPages, setExtraPages] = useState(1);
  const [firstPageTyped, setFirstPageTyped] = useState<number | null>(null);
  const service = SERVICES.find((s) => s.id === serviceId) ?? SERVICES[0];
  const firstPage = clamp(firstPageTyped ?? currentPage, 1, pageCount);
  const lastPage = clamp(firstPage + extraPages, firstPage, Math.min(pageCount, firstPage + MAX_PAGES - 1));

  async function ask() {
    setBusy(true);
    try {
      let passage: Passage;
      let attachment: Attachment;
      const single = (picture: Capture): Attachment => ({
        capture: picture,
        pictures: async () => [{ pageNumber: picture.pageNumber, png: await captureAsPng(picture) }],
      });
      if (capture) {
        passage = { pageNumber: capture.pageNumber };
        attachment = single(capture);
      } else if (several) {
        passage = { firstPage, lastPage };
        const numbers = Array.from({ length: lastPage - firstPage + 1 }, (_, i) => firstPage + i);
        attachment = {
          capture: null,
          async pictures() {
            const pictures = [];
            for (const pageNumber of numbers) pictures.push({ pageNumber, png: await pagePicture(pageNumber) });
            return pictures;
          },
        };
      } else {
        const canvas = await drawnCanvas(currentPage);
        const page = canvas && captureWholePage(canvas, currentPage);
        if (!page) throw new Error("このページはまだ表示されていません");
        passage = { pageNumber: currentPage };
        attachment = single(page);
      }
      const context = { bookTitle, chapterTitle: chapterTitleAt("pageNumber" in passage ? passage.pageNumber : firstPage) };
      setOutcome(await service.ask(studyPrompt(context, passage, withVisual), attachment));
    } catch (e) {
      setOutcome({ hint: `${service.label} に渡せませんでした。${readerMessage(e)}`, failed: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="外部の AI に聞く" className="flex flex-col gap-2 border-b px-3 py-2">
      <div className="flex items-center gap-2">
        <h3 className="flex-1 text-xs font-semibold">外部の AI に聞く</h3>
        <select
          aria-label="聞く相手"
          className="border-input bg-background h-7 rounded-md border px-1.5 text-xs"
          value={service.id}
          onChange={(e) => {
            saveService(e.target.value);
            setServiceId(e.target.value);
            setOutcome(null);
          }}
        >
          {SERVICES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-col gap-1.5 text-xs">
        <div className="flex items-center gap-1" role="group" aria-label="聞く対象">
          <TargetButton active={!capture && !several} title="表示中のページをまるごと渡す" onClick={() => (onClearCapture(), setSeveral(false))}>
            <File />
            このページ
          </TargetButton>
          <TargetButton active={capture !== null} title="ページの一部を囲んで渡す (C)" onClick={onStartCapture}>
            <ScanSearch />
            範囲を囲む
          </TargetButton>
          <TargetButton
            active={!capture && several}
            title="何ページかを、1 ページ 1 枚の画像でまとめて渡す"
            onClick={() => (onClearCapture(), setSeveral(true))}
          >
            <Files />
            複数ページ
          </TargetButton>
        </div>

        {capture ? (
          <span className="bg-background flex items-center gap-1.5 rounded-md border p-1">
            <img src={capture.previewUrl} alt="囲んだ範囲" className="max-h-20 w-0 min-w-0 flex-1 object-contain object-left" />
            <button
              type="button"
              aria-label="囲んだ範囲を外す"
              className="text-muted-foreground hover:text-foreground shrink-0"
              onClick={onClearCapture}
            >
              <X className="size-3" />
            </button>
          </span>
        ) : several ? (
          <span className="text-muted-foreground flex flex-wrap items-center gap-1">
            <PageBox label="開始ページ" value={firstPage} max={pageCount} onChange={setFirstPageTyped} />
            〜
            <PageBox
              label="終了ページ"
              value={lastPage}
              max={pageCount}
              onChange={(n) => setExtraPages(clamp(n - firstPage, 0, MAX_PAGES - 1))}
            />
            ページを、{lastPage - firstPage + 1} 枚の画像で渡します (最大 {MAX_PAGES} ページ)
          </span>
        ) : (
          <span className="text-muted-foreground">表示中の {currentPage} ページを、画像で渡します</span>
        )}
      </div>

      <div className="flex items-center gap-2">
        <Button size="sm" className="flex-1" disabled={busy} onClick={() => void ask()}>
          <Send />
          {busy ? "準備しています…" : "解説を頼む"}
        </Button>
        <label className="flex shrink-0 items-center gap-1 text-xs" title="自分で動かして確かめられる図も作るように頼む">
          <input type="checkbox" checked={withVisual} onChange={toggleVisual} />
          ビジュアルも作る
        </label>
      </div>

      {outcome && (
        <div
          role={outcome.failed ? "alert" : "status"}
          className={`flex flex-col items-start gap-1 text-xs ${outcome.failed ? "text-destructive" : "text-muted-foreground"}`}
        >
          {outcome.hint}
          {outcome.steps && (
            <ol className="list-decimal pl-4">
              {outcome.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          )}
          {outcome.promptToCopy !== undefined && (
            <div className="flex flex-wrap gap-1">
              {/* A needed step where the question is not typed in for the reader; a spare elsewhere. */}
              <Button
                variant={outcome.questionNeedsPasting ? "default" : "ghost"}
                size="xs"
                title={outcome.questionNeedsPasting ? undefined : "質問文が入力欄に入っていなかったとき用"}
                onClick={() => void copyPrompt(outcome.promptToCopy!)}
              >
                <Copy />
                質問文をコピー
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function TargetButton({
  active,
  title,
  onClick,
  children,
}: {
  active: boolean;
  title?: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button
      variant={active ? "secondary" : "ghost"}
      size="xs"
      aria-pressed={active}
      title={title}
      className={cn("flex-1", active && "ring-border ring-1")}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

function PageBox({ label, value, max, onChange }: { label: string; value: number; max: number; onChange: (n: number) => void }) {
  return (
    <input
      aria-label={label}
      type="number"
      min={1}
      max={max}
      className="border-input bg-background h-6 w-14 rounded-md border px-1 text-center tabular-nums"
      value={value}
      onChange={(e) => {
        const n = Number.parseInt(e.target.value, 10);
        if (!Number.isNaN(n)) onChange(n);
      }}
    />
  );
}
