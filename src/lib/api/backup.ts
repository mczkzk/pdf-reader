import { call } from "./commands";

/** Writes a copy of the library (entries, reading positions, annotations, bookmarks, translations, summaries; not the PDFs) to `path`. */
export async function exportBackup(path: string): Promise<void> {
  await call("export_backup", { path });
}

/** Replaces the library with a backup. Resolves to where the previous library was kept. */
export function importBackup(path: string): Promise<string> {
  return call("import_backup", { path });
}
