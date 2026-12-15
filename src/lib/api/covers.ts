import { call } from "./commands";

// Mirrors `Cover` in src-tauri/src/db/covers.rs. `image` is a "data:image/jpeg;base64,..."
// address, ready to give to an <img>.
export type Cover = { documentId: number; image: string };

/** The covers of all books that have one. */
export function listCovers(): Promise<Cover[]> {
  return call("list_covers", {});
}

/** Saves a book's cover, replacing an earlier one. */
export async function saveCover(documentId: number, image: string): Promise<void> {
  await call("save_cover", { id: documentId, image });
}
