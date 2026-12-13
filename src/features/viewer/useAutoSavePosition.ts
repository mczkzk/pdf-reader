import { useCallback, useEffect, useRef } from "react";

import { saveReadingProgress, type ReadingPosition, type ReadingProgress } from "@/lib/api/readingProgress";

// Long enough that scrolling does not write on every frame, short enough that little is lost if
// the app is force-quit.
const SAVE_DELAY_MS = 500;

/**
 * Saves the reading position a moment after it stops changing, and right away when the document
 * is closed or the window goes away.
 * `getPosition` returns `null` until the saved position has been restored, so opening a book
 * never overwrites where the reader left off with page 1.
 * Returns `schedule`, to call whenever the position may have changed.
 */
export function useAutoSavePosition(
  documentId: number,
  getPosition: () => ReadingPosition | null,
  onSaved: (progress: ReadingProgress) => void,
): () => void {
  const getPositionRef = useRef(getPosition);
  getPositionRef.current = getPosition;
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;
  const timerRef = useRef<number | null>(null);
  const lastSavedRef = useRef<string | null>(null);

  const flush = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const position = getPositionRef.current();
    if (position === null) return;
    // Opening and closing without moving should still update "last read", so only the very same
    // position twice in a row is skipped.
    const key = JSON.stringify(position);
    if (key === lastSavedRef.current) return;
    lastSavedRef.current = key;
    saveReadingProgress(documentId, position).then(
      (saved) => onSavedRef.current(saved),
      (e: unknown) => {
        lastSavedRef.current = null;
        console.error("Could not save the reading position", e);
      },
    );
  }, [documentId]);

  const schedule = useCallback(() => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(flush, SAVE_DELAY_MS);
  }, [flush]);

  useEffect(() => {
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", flush);
      // Switching to another book unmounts the viewer: save where this one was left.
      flush();
    };
  }, [flush]);

  return schedule;
}
