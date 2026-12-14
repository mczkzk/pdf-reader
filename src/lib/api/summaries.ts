import { call } from "./commands";

// Mirrors `Summary` in src-tauri/src/db/summaries.rs.
export type Summary = {
  firstPage: number;
  lastPage: number;
  title: string;
  model: string;
  text: string;
  createdAt: string;
};

/** `null` when these pages have not been summarized yet. */
export function getSummary(documentId: number, firstPage: number, lastPage: number): Promise<Summary | null> {
  return call("get_summary", { id: documentId, firstPage, lastPage });
}

export function listSummaries(documentId: number): Promise<Summary[]> {
  return call("list_summaries", { id: documentId });
}

/** Saves a summary, replacing an earlier one of the same pages. */
export function saveSummary(documentId: number, summary: Omit<Summary, "createdAt">): Promise<Summary> {
  return call("save_summary", { id: documentId, summary });
}
