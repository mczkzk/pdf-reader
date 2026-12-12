import { invoke } from "@tauri-apps/api/core";

// Mirrors `ReadingPosition` in src-tauri/src/db/reading_progress.rs.
export type ReadingPosition = {
  currentPage: number;
  // Where the reading line (a little below the top of the screen) is on the current page,
  // from 0 (top) to 1 (bottom).
  scrollPosition: number;
  // 1 means 100%.
  zoomLevel: number;
  // When set, the page is fitted to the window and zoomLevel is only what that gave last time.
  zoomFit: "width" | "page" | null;
  displayMode: "single" | "continuous";
  // How much of the document has been read, from 0 to 1.
  progress: number;
};

// Mirrors `ReadingProgress` in src-tauri/src/db/reading_progress.rs.
export type ReadingProgress = ReadingPosition & {
  lastReadAt: string | null;
};

/** `null` when the document has never been opened. */
export function getReadingProgress(id: number): Promise<ReadingProgress | null> {
  return invoke<ReadingProgress | null>("get_reading_progress", { id });
}

export function saveReadingProgress(id: number, position: ReadingPosition): Promise<ReadingProgress> {
  return invoke<ReadingProgress>("save_reading_progress", { id, position });
}
