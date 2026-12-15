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
  // Goes up with every book opened. A change still on its way when another book is opened
  // belongs to the old one: it must not land in the new book's list or undo history, where
  // undoing it would delete a mark of a book that is not even on screen.
  const session = useRef(0);

  useEffect(() => {
    session.current += 1;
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

  /** `task` is told whether the book it was started for is still the open one. */
  const run = useCallback(<T,>(task: (stillOpen: () => boolean) => Promise<T>): Promise<T | null> => {
    const mine = session.current;
    const stillOpen = () => session.current === mine;
    const next = queue.current
      .then(() => task(stillOpen))
      .catch((e: unknown) => {
        if (stillOpen()) setError(`変更を保存できませんでした: ${readerMessage(e)}`);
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
      run(async (stillOpen) => {
        if (documentId === null) throw new Error("本が開かれていません");
        const created = await createAnnotation(documentId, input);
        if (!stillOpen()) return created;
        put(created);
        record({ type: "create", after: created });
        return created;
      }),
    [documentId, run, record],
  );

  const update = useCallback(
    (before: Annotation, input: AnnotationInput) =>
      run(async (stillOpen) => {
        const after = await updateAnnotation(before.id, input);
        if (!stillOpen()) return after;
        replace(after);
        record({ type: "update", before, after });
        return after;
      }),
    [run, record],
  );

  const remove = useCallback(
    (before: Annotation) =>
      run(async (stillOpen) => {
        await deleteAnnotation(before.id);
        if (!stillOpen()) return;
        drop(before.id);
        record({ type: "delete", before });
      }),
    [run, record],
  );

  const apply = async (change: Change, direction: "undo" | "redo", stillOpen: () => boolean) => {
    const undoing = direction === "undo";
    // Saved first, shown only if the book is still the open one.
    const show = (step: () => void) => stillOpen() && step();
    if (change.type === "create") {
      if (undoing) {
        await deleteAnnotation(change.after.id);
        show(() => drop(change.after.id));
      } else {
        const restored = await restoreAnnotation(change.after);
        show(() => put(restored));
      }
    } else if (change.type === "delete") {
      if (undoing) {
        const restored = await restoreAnnotation(change.before);
        show(() => put(restored));
      } else {
        await deleteAnnotation(change.before.id);
        show(() => drop(change.before.id));
      }
    } else {
      const target = undoing ? change.before : change.after;
      const updated = await updateAnnotation(target.id, target);
      show(() => replace(updated));
    }
  };

  // One step back or forward: the change moves from one stack to the other only once it is
  // saved. If saving fails it stays where it was, so the step can be tried again.
  const step = useCallback(
    (direction: "undo" | "redo") =>
      run(async (stillOpen) => {
        // Asked for in one book and reached after another was opened: these stacks are no
        // longer the ones it was meant for.
        if (!stillOpen()) return;
        const [from, to] = direction === "undo" ? [undoStack, redoStack] : [redoStack, undoStack];
        const change = from.current[from.current.length - 1];
        if (!change) return;
        await apply(change, direction, stillOpen);
        if (!stillOpen()) return;
        from.current.pop();
        to.current.push(change);
        syncHistorySize();
      }),
    [run],
  );
  const undo = useCallback(() => step("undo"), [step]);
  const redo = useCallback(() => step("redo"), [step]);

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
