import { call, type AutoBackupResult } from "./commands";

/** Writes a copy of the library (entries, reading positions, annotations, bookmarks, translations, summaries; not the PDFs) to `path`. */
export async function exportBackup(path: string): Promise<void> {
  await call("export_backup", { path });
}

/** Replaces the library with a backup. Resolves to where the previous library was kept. */
export function importBackup(path: string): Promise<string> {
  return call("import_backup", { path });
}

/**
 * Writes today's copy of the library into `folder` (`day` as `2026-01-31`) and removes the
 * oldest of these copies. Does nothing when the library has not changed since the last one.
 */
export function autoBackup(folder: string, day: string): Promise<AutoBackupResult> {
  return call("auto_backup", { folder, day });
}
