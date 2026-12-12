import { invoke } from "@tauri-apps/api/core";

// Mirrors `DatabaseInfo` in src-tauri/src/commands.rs.
export type DatabaseInfo = {
  path: string;
  schemaVersion: number;
};

export function getDatabaseInfo(): Promise<DatabaseInfo> {
  return invoke<DatabaseInfo>("get_database_info");
}
