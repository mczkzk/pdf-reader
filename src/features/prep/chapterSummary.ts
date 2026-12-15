import { summarizeChapter } from "@/lib/ai/summarize";
import { getSummary, saveSummary } from "@/lib/api/summaries";
import type { Chapter } from "@/lib/pdf/outline";

type Request = {
  documentId: number;
  chapter: Chapter;
  readPage: (pageNumber: number) => Promise<string>;
  model: string;
  skipThinking: boolean;
  signal: AbortSignal;
  /** Write it again even if one is saved. */
  fresh?: boolean;
  onProgress?: (done: number, total: number) => void;
};

type Result = { text: string; model: string };

// Summaries being written right now. Asked for twice at the same moment, a chapter is written
// once and the second request waits for the first. (Today only the background preparation
// asks, one job at a time, so this guards against a second caller being added later.) A
// `fresh` request always writes its own.
const writing = new Map<string, Promise<Result>>();

/** The saved summary of a chapter, or a newly written one, which is then saved. */
export async function chapterSummary(request: Request): Promise<Result> {
  const { documentId, chapter, fresh } = request;
  if (!fresh) {
    const saved = await getSummary(documentId, chapter.firstPage, chapter.lastPage);
    if (saved) return { text: saved.text, model: saved.model };
  }
  const key = `${documentId}:${chapter.firstPage}-${chapter.lastPage}`;
  const running = writing.get(key);
  if (running && !fresh) return running;

  const result = write(request).finally(() => {
    if (writing.get(key) === result) writing.delete(key);
  });
  writing.set(key, result);
  return result;
}

async function write({ documentId, chapter, readPage, model, skipThinking, signal, onProgress }: Request): Promise<Result> {
  const pageNumbers = Array.from({ length: chapter.lastPage - chapter.firstPage + 1 }, (_, i) => chapter.firstPage + i);
  const text = await summarizeChapter({
    model,
    title: chapter.title,
    pages: await Promise.all(pageNumbers.map(readPage)),
    skipThinking,
    signal,
    onProgress,
  });
  // Stopped while the last answer was arriving: nothing half-asked-for is saved.
  signal.throwIfAborted();
  await saveSummary(documentId, { ...chapter, model, text });
  return { text, model };
}
