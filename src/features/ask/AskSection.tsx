import { useState } from "react";
import { Copy, ScanSearch, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { readerMessage } from "@/lib/errors";
import { clamp, cn } from "@/lib/utils";

import { captureWholePage } from "./capture";
import { STUDY_PRESETS, studyPrompt, type Passage, type StudyPreset } from "./prompts";
import { copyPrompt, saveService, savedService, SERVICES, type AskOutcome, type Attachment, type Capture } from "./services";

type Props = {
  currentPage: number;
  pageCount: number;
  /** A part of a page framed with the capture tool, which then is what is asked about. */
  capture: Capture | null;
  onClearCapture: () => void;
  /** Switches to the tool that frames part of a page. */
  onStartCapture: () => void;
  /** The text of a page, for asking about several pages at once. */
  readPage: (pageNumber: number) => Promise<string>;
  bookTitle: string;
  /** The table of contents entry a page belongs to. */
  chapterTitleAt: (pageNumber: number) => string | null;
};

// More pages than this would be more text than fits comfortably in one question.
const MAX_PAGES = 30;

/**
 * Hands part of the book to an outside AI (ChatGPT, Claude, Gemini) with a ready-made study
 * question. The AI on this Mac is too slow and too plain for studying in depth: these services
 * answer fast, read pictures, and can build things to interact with. Nothing leaves the Mac until
 * the reader presses one of these buttons.
 *
 * What is asked about, with the least effort first: the page on screen as a picture (nothing to
 * select), a framed part of a page as a picture, or several pages as text. Several pages go as
 * text because the services shrink a tall picture of many pages until it cannot be read.
 */
export function AskSection({
  currentPage,
  pageCount,
  capture,
  onClearCapture,
  onStartCapture,
  readPage,
  bookTitle,
  chapterTitleAt,
}: Props) {
  const [serviceId, setServiceId] = useState(() => savedService().id);
  const [outcome, setOutcome] = useState<(Partial<AskOutcome> & { hint: string; failed?: boolean }) | null>(null);
  const [several, setSeveral] = useState(false);
  // Counted from the page on screen, so the range follows the reader until they change it.
  const [extraPages, setExtraPages] = useState(4);
  const [firstPageTyped, setFirstPageTyped] = useState<number | null>(null);
  const service = SERVICES.find((s) => s.id === serviceId) ?? SERVICES[0];
  const firstPage = clamp(firstPageTyped ?? currentPage, 1, pageCount);
  const lastPage = clamp(firstPage + extraPages, firstPage, Math.min(pageCount, firstPage + MAX_PAGES - 1));

  async function ask(preset: StudyPreset) {
    try {
      let passage: Passage;
      let attachment: Attachment;
      if (capture) {
        passage = { kind: "picture", pageNumber: capture.pageNumber };
        attachment = { kind: "picture", capture };
      } else if (several) {
        passage = { kind: "pages", firstPage, lastPage };
        const numbers = Array.from({ length: lastPage - firstPage + 1 }, (_, i) => firstPage + i);
        const texts = await Promise.all(numbers.map(readPage));
        attachment = { kind: "text", text: numbers.map((n, i) => `--- ${n} ページ ---\n${texts[i].trim()}`).join("\n\n") };
      } else {
        const canvas = document.querySelector<HTMLCanvasElement>(`main [data-page="${currentPage}"] canvas`);
        const page = canvas && captureWholePage(canvas, currentPage);
        if (!page) throw new Error("このページはまだ表示されていません");
        passage = { kind: "picture", pageNumber: currentPage };
        attachment = { kind: "picture", capture: page };
      }
      const context = { bookTitle, chapterTitle: chapterTitleAt(passage.kind === "picture" ? passage.pageNumber : firstPage) };
      setOutcome(await service.ask(studyPrompt(preset, context, passage), attachment));
    } catch (e) {
      setOutcome({ hint: `${service.label} に渡せませんでした。${readerMessage(e)}`, failed: true });
    }
  }

  return (
    <section aria-label="外部の AI に聞く" className="flex flex-col gap-2 border-b p-2">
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
          <TargetButton active={!capture && !several} onClick={() => (onClearCapture(), setSeveral(false))}>
            このページ
          </TargetButton>
          <TargetButton active={capture !== null} title="ページの一部を囲んで、画像で渡す (C)" onClick={onStartCapture}>
            <ScanSearch />
            範囲を囲む
          </TargetButton>
          <TargetButton
            active={!capture && several}
            title="何ページかをまとめて、本文の文字で渡す (図は含まれません)"
            onClick={() => (onClearCapture(), setSeveral(true))}
          >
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
          <span className="text-muted-foreground flex items-center gap-1">
            <PageBox label="開始ページ" value={firstPage} max={pageCount} onChange={setFirstPageTyped} />
            〜
            <PageBox
              label="終了ページ"
              value={lastPage}
              max={pageCount}
              onChange={(n) => setExtraPages(clamp(n - firstPage, 0, MAX_PAGES - 1))}
            />
            ページの本文を渡します (図は含まれません)
          </span>
        ) : (
          <span className="text-muted-foreground">表示中の {currentPage} ページを、画像で渡します</span>
        )}
      </div>

      <div className="grid grid-cols-3 gap-1">
        {STUDY_PRESETS.map((preset) => (
          <Button key={preset.id} variant="outline" size="xs" title={preset.request} onClick={() => void ask(preset)}>
            {preset.label}
          </Button>
        ))}
      </div>

      {outcome && (
        <div
          role={outcome.failed ? "alert" : "status"}
          className={`flex flex-col items-start gap-1 text-xs ${outcome.failed ? "text-destructive" : "text-muted-foreground"}`}
        >
          {outcome.hint}
          {outcome.promptToCopy !== undefined && (
            <Button variant="outline" size="xs" onClick={() => void copyPrompt(outcome.promptToCopy!)}>
              <Copy />
              質問文をコピー (入っていないとき用)
            </Button>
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
