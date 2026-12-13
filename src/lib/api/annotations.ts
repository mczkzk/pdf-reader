import { invoke } from "@tauri-apps/api/core";

// Positions are in PDF points from the top left of the page as shown at scale 1,
// so annotations stay in place at any zoom.
export type Rect = { x: number; y: number; width: number; height: number };
export type HighlightData = {
  rects: Rect[];
  // The reader's own comment on the highlighted words.
  comment?: string;
};
export type InkData = { width: number; points: [number, number][] };
export type NoteData = { x: number; y: number };

// Mirrors `AnnotationInput` in src-tauri/src/db/annotations.rs. The database stores `data` as
// JSON without checking its fields, so these types are the only definition of that format.
export type AnnotationInput = {
  pageNumber: number;
  color: string;
  // The highlighted words, or the note's body. `null` for pen strokes.
  text: string | null;
} & (
  | { kind: "highlight"; data: HighlightData }
  | { kind: "ink"; data: InkData }
  | { kind: "note"; data: NoteData }
);

// Mirrors `Annotation` in src-tauri/src/db/annotations.rs.
export type Annotation = AnnotationInput & {
  id: number;
  documentId: number;
  createdAt: string;
  updatedAt: string;
};

export function listAnnotations(documentId: number): Promise<Annotation[]> {
  return invoke<Annotation[]>("list_annotations", { id: documentId });
}

export function createAnnotation(documentId: number, annotation: AnnotationInput): Promise<Annotation> {
  return invoke<Annotation>("create_annotation", { id: documentId, annotation });
}

/** Changes color, shape or text. Page and kind cannot change. */
export function updateAnnotation(annotationId: number, annotation: AnnotationInput): Promise<Annotation> {
  return invoke<Annotation>("update_annotation", { annotationId, annotation });
}

export function deleteAnnotation(annotationId: number): Promise<void> {
  return invoke<void>("delete_annotation", { annotationId });
}

/** Puts back a deleted annotation with its old id, for undo. */
export function restoreAnnotation(annotation: Annotation): Promise<Annotation> {
  return invoke<Annotation>("restore_annotation", { annotation });
}
