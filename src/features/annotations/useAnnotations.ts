import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { readerMessage } from "@/lib/errors";

import {
  createAnnotation,
  deleteAnnotation,
  listAnnotations,
  restoreAnnotation,
  updateAnnotation,
  type Annotation,
  type AnnotationInput,
} from "@/lib/api/annotations";

// Each change is kept with the full annotation before and after it, so undo and redo can put
// either one back. A deleted annotation comes back with its old id, so later entries that refer
// to it still match.
type Change =
  | { type: "create"; after: Annotation }
  | { type: "update"; before: Annotation; after: Annotation }
  | { type: "delete"; before: Annotation };

const HISTORY_LIMIT = 200;

/** `documentId` is `null` while no document is open. */
export function useAnnotations(documentId: number | null) {
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [error, setError] = useState<string | null>(null);
  const undoStack = useRef<Change[]>([]);
  const redoStack = useRef<Change[]>([]);
  const [historySize, setHistorySize] = useState({ undo: 0, redo: 0 });
  // Changes are sent one after another, so a fast undo cannot overtake the create it undoes.
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    // Another book has its own history: undo never reaches into the previous one.
    undoStack.current = [];
    redoStack.current = [];
    syncHistorySize();
    setAnnotations([]);
    setError(null);
    if (documentId === null) return;

    let cancelled = false;
    listAnnotations(documentId).then(
      (list) => !cancelled && setAnnotations(list),
      (e: unknown) => !cancelled && setError(`注釈を読み込めませんでした: ${readerMessage(e)}`),
    );
    return () => {
      cancelled = true;
    };
  }, [documentId]);

  /** In reading order: by page, then from the top of the page down. */
  const all = useMemo(
    () =>
      annotations
        // Measured once each, not on every comparison: a drawing can have thousands of points.
        .map((annotation) => ({ annotation, top: topOf(annotation) }))
        .sort((a, b) => a.annotation.pageNumber - b.annotation.pageNumber || a.top - b.top)
        .map(({ annotation }) => annotation),
    [annotations],
  );

  const byPage = useMemo(() => {
    const map = new Map<number, Annotation[]>();
    for (const a of annotations) {
      const list = map.get(a.pageNumber);
      if (list) list.push(a);
      else map.set(a.pageNumber, [a]);
    }
    return map;
  }, [annotations]);

  const run = useCallback(<T,>(task: () => Promise<T>): Promise<T | null> => {
    const next = queue.current.then(task).catch((e: unknown) => {
      setError(`変更を保存できませんでした: ${readerMessage(e)}`);
      return null;
    });
    queue.current = next;
    return next;
  }, []);

  const syncHistorySize = () =>
    setHistorySize({ undo: undoStack.current.length, redo: redoStack.current.length });

  const record = useCallback((change: Change) => {
    undoStack.current.push(change);
    if (undoStack.current.length > HISTORY_LIMIT) undoStack.current.shift();
    redoStack.current = [];
    syncHistorySize();
  }, []);

  const put = (a: Annotation) => setAnnotations((list) => [...list.filter((x) => x.id !== a.id), a]);
  const replace = (a: Annotation) => setAnnotations((list) => list.map((x) => (x.id === a.id ? a : x)));
  const drop = (id: number) => setAnnotations((list) => list.filter((x) => x.id !== id));

  const create = useCallback(
    (input: AnnotationInput) =>
      run(async () => {
        if (documentId === null) throw new Error("本が開かれていません");
        const created = await createAnnotation(documentId, input);
        put(created);
        record({ type: "create", after: created });
        return created;
      }),
    [documentId, run, record],
  );

  const update = useCallback(
    (before: Annotation, input: AnnotationInput) =>
      run(async () => {
        const after = await updateAnnotation(before.id, input);
        replace(after);
        record({ type: "update", before, after });
        return after;
      }),
    [run, record],
  );

  const remove = useCallback(
    (before: Annotation) =>
      run(async () => {
        await deleteAnnotation(before.id);
        drop(before.id);
        record({ type: "delete", before });
      }),
    [run, record],
  );

  const apply = async (change: Change, direction: "undo" | "redo") => {
    const undoing = direction === "undo";
    if (change.type === "create") {
      if (undoing) {
        await deleteAnnotation(change.after.id);
        drop(change.after.id);
      } else put(await restoreAnnotation(change.after));
    } else if (change.type === "delete") {
      if (undoing) put(await restoreAnnotation(change.before));
      else {
        await deleteAnnotation(change.before.id);
        drop(change.before.id);
      }
    } else {
      const target = undoing ? change.before : change.after;
      replace(await updateAnnotation(target.id, target));
    }
  };

  const undo = useCallback(
    () =>
      run(async () => {
        const change = undoStack.current.pop();
        if (!change) return;
        await apply(change, "undo");
        redoStack.current.push(change);
        syncHistorySize();
      }),
    [run],
  );

  const redo = useCallback(
    () =>
      run(async () => {
        const change = redoStack.current.pop();
        if (!change) return;
        await apply(change, "redo");
        undoStack.current.push(change);
        syncHistorySize();
      }),
    [run],
  );

  const dismissError = useCallback(() => setError(null), []);
  const canUndo = historySize.undo > 0;
  const canRedo = historySize.redo > 0;
  // One object that only changes when something in it does, so what reads it is not redrawn
  // whenever anything else on screen changes.
  return useMemo(
    () => ({ all, byPage, create, update, remove, undo, redo, canUndo, canRedo, error, dismissError }),
    [all, byPage, create, update, remove, undo, redo, canUndo, canRedo, error, dismissError],
  );
}

export type AnnotationsState = ReturnType<typeof useAnnotations>;

/** The highest point of an annotation on its page, in page points. */
export function topOf(a: Annotation): number {
  switch (a.kind) {
    case "highlight":
      return Math.min(...a.data.rects.map((r) => r.y));
    case "ink":
      // A loop, since spreading thousands of points into Math.min can overflow the call stack.
      return a.data.points.reduce((top, [, y]) => Math.min(top, y), Infinity);
    case "note":
      return a.data.y;
  }
}
