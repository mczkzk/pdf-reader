import { invoke } from "@tauri-apps/api/core";

// Mirrors `DocumentEntry` in src-tauri/src/commands.rs.
export type DocumentEntry = {
  id: number;
  filePath: string;
  title: string;
  author: string | null;
  // 0 until the PDF has been opened once and its pages counted.
  pageCount: number;
  createdAt: string;
  updatedAt: string;
  lastReadAt: string | null;
  fileExists: boolean;
};

export function listDocuments(): Promise<DocumentEntry[]> {
  return invoke<DocumentEntry[]>("list_documents");
}

export function addDocument(path: string): Promise<DocumentEntry> {
  return invoke<DocumentEntry>("add_document", { path });
}

export function updateDocumentMetadata(
  id: number,
  metadata: { author: string | null; pageCount: number },
): Promise<DocumentEntry> {
  return invoke<DocumentEntry>("update_document_metadata", { id, ...metadata });
}

export async function readDocumentFile(id: number): Promise<Uint8Array> {
  // The command sends raw bytes, which Tauri delivers as an ArrayBuffer.
  const buffer = await invoke<ArrayBuffer>("read_document_file", { id });
  return new Uint8Array(buffer);
}
