import { useEffect, useRef, useState } from "react";
import { Check, Copy, File, Files, Plus, ScanSearch, Send, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { readerMessage } from "@/lib/errors";
import { useRememberedToggle } from "@/lib/useRememberedToggle";
import { ThumbnailCanvas } from "@/features/thumbnails/ThumbnailPanel";
import { useNearPages } from "@/features/viewer/useNearPages";
import { usePageSizes } from "@/features/viewer/usePageSizes";
import type { PDFDocumentProxy } from "@/lib/pdf/pdfjs";
import { cn } from "@/lib/utils";

import { captureAsPng, captureWholePage } from "./capture";
import { pageList, studyPrompt, type Passage } from "./prompts";
import { copyPrompt, MAX_PICTURES, saveService, savedService, SERVICES, type AskOutcome, type Attachment, type Capture } from "./services";

type Props = {
  /** For the small pictures the pages to send are picked from. */
  pdf: PDFDocumentProxy;
  currentPage: number;
  /** Parts of pages framed with the capture tool, which then are what is asked about. */
  captures: Capture[];
  /** Lets one framed part go, or all of them with `null`. */
  onRemoveCapture: (capture: Capture | null) => void;
  /** Switches to the tool that frames part of a page. */
  /** Whether the capture tool is in hand on the page. */
  capturing: boolean;
  onStartCapture: () => void;
  onStopCapture: () => void;
  /** A page as PNG bytes, drawn for the purpose: for pages that are not on screen. */
  pagePicture: (pageNumber: number) => Promise<Uint8Array>;
  bookTitle: string;
  /** The table of contents entry a page belongs to. */
  chapterTitleAt: (pageNumber: number) => string | null;
};

const MAX_PAGES = MAX_PICTURES;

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
  pdf,
  currentPage,
  captures,
  onRemoveCapture,
  capturing,
  onStartCapture,
  onStopCapture,
  pagePicture,
  bookTitle,
  chapterTitleAt,
}: Props) {
  const [serviceId, setServiceId] = useState(() => savedService().id);
  const [outcome, setOutcome] = useState<(Partial<AskOutcome> & { hint: string; failed?: boolean }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [withVisual, toggleVisual] = useRememberedToggle("ask-with-visual", true);
  // What the reader chose to hand over when nothing is framed.
  const [target, setTarget] = useState<"page" | "several">("page");
  // A part can also be framed without the button (key C), and that is then what goes.
  const framed = captures.length > 0;
  // Framing is on from the moment the tool is in hand, before anything is framed, so the button
  // shows it was pressed and the reader is told what to do. Whether it is in hand is the page's
  // to say: kept here as well, the two disagreed after Esc, or after choosing the page instead.
  const framing = !framed && capturing;
  const several = target === "several" && !capturing;
  // Choosing the whole page or several pages puts the capture tool down and lets the parts go.
  const leaveFrames = () => (onStopCapture(), onRemoveCapture(null));
  const service = SERVICES.find((s) => s.id === serviceId) ?? SERVICES[0];
  // Until the reader picks pages themselves, the page on screen and the next one are picked,
  // and follow the reader as they turn pages.
  const [picked, setPicked] = useState<number[] | null>(null);
  const pages = picked ?? [currentPage, currentPage + 1].filter((n) => n <= pdf.numPages);

  async function ask() {
    setBusy(true);
    try {
      let passage: Passage;
      let attachment: Attachment;
      const single = (picture: Capture): Attachment => ({
        capture: picture,
        pictures: async () => [{ pageNumber: picture.pageNumber, png: await captureAsPng(picture) }],
      });
      if (captures.length === 1) {
        passage = { pageNumber: captures[0].pageNumber };
        attachment = single(captures[0]);
      } else if (framed) {
        // In page order, and as framed within a page: the order they are read in the book.
        const parts = captures.map((capture, i) => ({ capture, part: i + 1 })).sort((a, b) => a.capture.pageNumber - b.capture.pageNumber);
        passage = { partsFrom: parts.map((p) => p.capture.pageNumber) };
        attachment = {
          capture: null,
          pictures: () =>
            Promise.all(parts.map(async ({ capture, part }) => ({ pageNumber: capture.pageNumber, part, png: await captureAsPng(capture) }))),
        };
      } else if (several) {
        if (pages.length === 0) throw new Error("渡すページを選んでください");
        passage = { pages };
        const numbers = pages;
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
      const context = { bookTitle, chapterTitle: chapterTitleAt("pageNumber" in passage ? passage.pageNumber : "pages" in passage ? passage.pages[0] : passage.partsFrom[0]) };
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
        {/* Onto a second row in a narrow column, not cut off at its edge. */}
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="聞く対象">
          <TargetButton active={!framed && !capturing && target === "page"} title="表示中のページをまるごと渡す" onClick={() => (leaveFrames(), setTarget("page"))}>
            <File />
            このページ
          </TargetButton>
          <TargetButton active={framed || capturing} title="ページの一部を囲んで渡す (C)" onClick={onStartCapture}>
            <ScanSearch />
            範囲を囲む
          </TargetButton>
          <TargetButton
            active={!framed && several}
            title="何ページかを、1 ページ 1 枚の画像でまとめて渡す"
            onClick={() => (leaveFrames(), setTarget("several"))}
          >
            <Files />
            複数ページ
          </TargetButton>
        </div>

        {framed ? (
          <>
            <ul aria-label="囲んだ範囲" className="flex flex-wrap gap-1.5">
              {captures.map((capture, i) => (
                <li key={`${i}:${capture.previewUrl.length}`} className="bg-background relative rounded-md border p-1">
                  <img src={capture.previewUrl} alt={`囲んだ範囲 ${i + 1} (${capture.pageNumber} ページ)`} className="h-16 max-w-28 object-contain" />
                  <button
                    type="button"
                    aria-label={`囲んだ範囲 ${i + 1} を外す`}
                    title="この範囲を外す"
                    className="bg-background text-muted-foreground hover:text-foreground absolute -top-1.5 -right-1.5 rounded-full border p-0.5 shadow-sm"
                    onClick={() => (captures.length === 1 && setTarget("page"), onRemoveCapture(capture))}
                  >
                    <X className="size-3" />
                  </button>
                </li>
              ))}
            </ul>
            <span className="text-muted-foreground flex items-center gap-1">
              <span className="flex-1">
                {captures.length} か所を、{captures.length} 枚の画像で渡します
                {captures.length >= MAX_PICTURES && ` (最大 ${MAX_PICTURES} か所)`}
              </span>
              <Button
                variant="ghost"
                size="xs"
                disabled={captures.length >= MAX_PICTURES}
                title="ページの別の部分も囲んで、一緒に渡す (C)"
                onClick={onStartCapture}
              >
                <Plus />
                もう 1 か所囲む
              </Button>
            </span>
          </>
        ) : framing ? (
          <span className="text-muted-foreground">ページの上で、渡したい部分をドラッグして囲んでください</span>
        ) : several ? (
          <>
            <PagePicker pdf={pdf} currentPage={currentPage} picked={pages} onPick={setPicked} />
            <span className="text-muted-foreground flex items-center gap-1">
              <span className="flex-1">
                {pages.length === 0
                  ? "渡すページをクリックで選んでください"
                  : `${pageList(pages)} ページを、${pages.length} 枚の画像で渡します`}
                {pages.length >= MAX_PAGES && ` (最大 ${MAX_PAGES} ページ)`}
              </span>
              {picked && (
                <button type="button" className="hover:text-foreground shrink-0 underline" onClick={() => setPicked(null)}>
                  選び直す
                </button>
              )}
            </span>
          </>
        ) : (
          <span className="text-muted-foreground">表示中の {currentPage} ページを、画像で渡します</span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" className="flex-1" disabled={busy || framing} onClick={() => void ask()}>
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

// Small enough that several fit side by side in the column, large enough to tell pages apart.
const PICK_WIDTH = 64;

/**
 * Every page as a small picture in one row that scrolls sideways; a click picks a page or lets
 * it go. With Shift, all the pages from the one clicked before up to this one are picked.
 */
function PagePicker({
  pdf,
  currentPage,
  picked,
  onPick,
}: {
  pdf: PDFDocumentProxy;
  currentPage: number;
  picked: number[];
  onPick: (pages: number[]) => void;
}) {
  const sizes = usePageSizes(pdf);
  // State, not a ref, so the row is watched once it exists (it is not drawn while sizes load).
  const [row, setRow] = useState<HTMLUListElement | null>(null);
  const itemRefs = useRef<(HTMLLIElement | null)[]>([]);
  const nearPages = useNearPages(row, itemRefs, sizes);
  const lastClicked = useRef<number | null>(null);

  // Starts at the page being read, and comes back to it when the reader turns the page. Only
  // the row itself is scrolled: `scrollIntoView` would also move the column around it.
  useEffect(() => {
    const item = itemRefs.current[currentPage - 1];
    if (row && item) row.scrollLeft = item.offsetLeft - row.offsetLeft - PICK_WIDTH / 2;
  }, [row, currentPage]);

  if (sizes === null) return <p className="text-muted-foreground">ページを並べています…</p>;

  const full = picked.length >= MAX_PAGES;
  const click = (pageNumber: number, wholeRun: boolean) => {
    const from = lastClicked.current;
    lastClicked.current = pageNumber;
    if (picked.includes(pageNumber) && !wholeRun) return onPick(picked.filter((n) => n !== pageNumber));
    const wanted =
      wholeRun && from !== null
        ? Array.from({ length: Math.abs(pageNumber - from) + 1 }, (_, i) => Math.min(from, pageNumber) + i)
        : [pageNumber];
    // Past the most a chat takes, the ones nearest the page clicked before are kept.
    const added = wanted.filter((n) => !picked.includes(n)).slice(0, MAX_PAGES - picked.length);
    // In page order, whatever order they were clicked in: that is the order the pictures go in.
    onPick([...picked, ...added].sort((a, b) => a - b));
  };

  return (
    <ul ref={setRow} aria-label="渡すページ" className="flex gap-2 overflow-x-auto px-0.5 pt-1 pb-1.5">
      {sizes.map((size, i) => {
        const pageNumber = i + 1;
        const isPicked = picked.includes(pageNumber);
        return (
          <li
            key={pageNumber}
            ref={(el) => {
              itemRefs.current[i] = el;
            }}
            data-page={pageNumber}
            className="shrink-0"
          >
            <button
              type="button"
              aria-label={`${pageNumber} ページ`}
              aria-pressed={isPicked}
              disabled={full && !isPicked}
              title={full && !isPicked ? `一度に渡せるのは ${MAX_PAGES} ページまでです` : undefined}
              onClick={(e) => click(pageNumber, e.shiftKey)}
              className="group flex flex-col items-center gap-0.5 disabled:opacity-40"
            >
              <span
                className={cn(
                  "relative block overflow-hidden rounded-sm bg-white shadow-sm transition-shadow",
                  isPicked ? "ring-primary ring-2" : "ring-border ring-1 group-hover:ring-2",
                )}
                style={{ width: PICK_WIDTH, height: Math.round((size.height / size.width) * PICK_WIDTH) }}
              >
                {nearPages.has(pageNumber) && <ThumbnailCanvas pdf={pdf} pageNumber={pageNumber} width={PICK_WIDTH} />}
                {isPicked && (
                  <span className="bg-primary text-primary-foreground absolute top-0.5 right-0.5 rounded-full p-0.5">
                    <Check className="size-2.5" strokeWidth={3} />
                  </span>
                )}
              </span>
              <span className={cn("tabular-nums", isPicked ? "text-foreground font-medium" : "text-muted-foreground")}>
                {pageNumber}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
