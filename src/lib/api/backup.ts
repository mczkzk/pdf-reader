import { invoke } from "@tauri-apps/api/core";

/** Writes a copy of the library (entries, reading positions, annotations, bookmarks, translations, summaries; not the PDFs) to `path`. */
export function exportBackup(path: string): Promise<void> {
  return invoke<void>("export_backup", { path });
}

/** Replaces the library with a backup. Resolves to where the previous library was kept. */
export function importBackup(path: string): Promise<string> {
  return invoke<string>("import_backup", { path });
}
