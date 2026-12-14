import { useState } from "react";
import { Copy, ScanSearch, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { PageSelection } from "@/features/ai/useTextSelection";
import { readerMessage } from "@/lib/errors";

import { STUDY_PRESETS, studyPrompt, type ReadingContext, type StudyPreset } from "./prompts";
import { copyPrompt, saveService, savedService, SERVICES, type AskOutcome, type Capture } from "./services";

type Props = {
  /** Text selected on a page, if any. A framed picture takes its place when there is one. */
  selection: PageSelection | null;
  onClearSelection: () => void;
  capture: Capture | null;
  onClearCapture: () => void;
  /** Switches to the tool that frames part of a page. */
  onStartCapture: () => void;
  bookTitle: string;
  /** The table of contents entry a page belongs to. */
  chapterTitleAt: (pageNumber: number) => string | null;
};

/**
 * Hands a passage to an outside AI (Claude, ChatGPT, Gemini) with a ready-made study question.
 * The AI on this Mac is too slow and too plain for studying in depth: these services answer
 * fast, read pictures, and can build things to interact with. Nothing leaves the Mac until the
 * reader presses one of these buttons.
 */
export function AskSection({ selection, onClearSelection, capture, onClearCapture, onStartCapture, bookTitle, chapterTitleAt }: Props) {
  const [serviceId, setServiceId] = useState(() => savedService().id);
  const [outcome, setOutcome] = useState<(Partial<AskOutcome> & { hint: string; failed?: boolean }) | null>(null);
  const service = SERVICES.find((s) => s.id === serviceId) ?? SERVICES[0];
  const hasTarget = capture !== null || selection !== null;

  async function ask(preset: StudyPreset) {
    const pageNumber = capture?.pageNumber ?? selection?.pageNumber;
    if (pageNumber === undefined) return;
    const context: ReadingContext = { bookTitle, chapterTitle: chapterTitleAt(pageNumber), pageNumber };
    const prompt = studyPrompt(preset, context, capture ? null : (selection?.text ?? null));
    try {
      setOutcome(await service.ask(prompt, capture));
    } catch (e) {
      setOutcome({ hint: `${service.label} を開けませんでした。${readerMessage(e)}`, failed: true });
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

      <div className="flex items-center gap-1.5 text-xs">
        <span className="text-muted-foreground shrink-0">対象:</span>
        {capture ? (
          <span className="bg-background flex min-w-0 flex-1 items-center gap-1.5 rounded-md border p-1">
            <img src={capture.previewUrl} alt="囲んだ範囲" className="max-h-20 w-0 min-w-0 flex-1 object-contain object-left" />
            <ClearButton label="囲んだ範囲を外す" onClick={onClearCapture} />
          </span>
        ) : selection ? (
          <span className="bg-background flex min-w-0 flex-1 items-center gap-1 rounded-md border px-1.5 py-0.5">
            <span className="min-w-0 flex-1 truncate" title={selection.text}>
              “{selection.text}”
            </span>
            <ClearButton label="選択を外す" onClick={onClearSelection} />
          </span>
        ) : (
          <span className="text-muted-foreground min-w-0 flex-1">ページの文字を選ぶか、範囲を囲んでください</span>
        )}
        <Button variant="outline" size="xs" title="図や数式も含めて、範囲を画像で渡す (C)" onClick={onStartCapture}>
          <ScanSearch />
          範囲を囲む
        </Button>
      </div>

      <div className="grid grid-cols-3 gap-1">
        {STUDY_PRESETS.map((preset) => (
          <Button
            key={preset.id}
            variant="outline"
            size="xs"
            disabled={!hasTarget}
            title={preset.request}
            onClick={() => void ask(preset)}
          >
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

function ClearButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} className="text-muted-foreground hover:text-foreground shrink-0" onClick={onClick}>
      <X className="size-3" />
    </button>
  );
}
