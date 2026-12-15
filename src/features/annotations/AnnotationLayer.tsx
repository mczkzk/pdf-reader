import { useEffect, useRef, useState, type RefObject } from "react";
import { StickyNote, Trash2 } from "lucide-react";
import { Popover } from "radix-ui";

import { Button } from "@/components/ui/button";
import type { Annotation, Rect } from "@/lib/api/annotations";
import { cn } from "@/lib/utils";

import { capturePage } from "@/features/ask/capture";
import type { Capture } from "@/features/ask/services";

import { ColorSwatch } from "./ColorSwatch";
import { hitTest, inkPath, mergeLineRects, NOTE_SIZE_PT } from "./geometry";
import { PEN_WIDTH_PT, TOOL_COLORS, type Tool } from "./tools";
import type { AnnotationsState } from "./useAnnotations";

/** What every page needs to show and change annotations. */
export type PageAnnotations = {
  annotations: Annotation[];
  tool: Tool;
  color: string;
  actions: Pick<AnnotationsState, "create" | "update" | "remove">;
  /** Called with the part of the page framed with the capture tool. */
  onCapture: (capture: Capture) => void;
};

type ShapesProps = { annotations: Annotation[]; scale: number };

/**
 * Highlights and pen strokes. Drawn above the page image but below the invisible text, so the
 * text can still be selected through them.
 */
export function AnnotationShapes({ annotations, scale }: ShapesProps) {
  return (
    <svg className="pointer-events-none absolute inset-0 h-full w-full mix-blend-multiply" aria-hidden>
      {annotations.map((a) => {
        if (a.kind === "highlight") {
          const last = a.data.rects[a.data.rects.length - 1];
          return (
            <g key={a.id}>
              {a.data.rects.map((r, i) => (
                <rect
                  key={i}
                  x={r.x * scale}
                  y={r.y * scale}
                  width={r.width * scale}
                  height={r.height * scale}
                  rx={2}
                  fill={a.color}
                  fillOpacity={0.45}
                />
              ))}
              {/* A dot at the end of a highlight that has a comment. */}
              {a.data.comment && last && (
                <circle
                  cx={(last.x + last.width) * scale}
                  cy={last.y * scale}
                  r={4}
                  fill={a.color}
                  stroke="rgb(0 0 0 / 0.45)"
                  strokeWidth={1}
                />
              )}
            </g>
          );
        }
        if (a.kind === "ink") {
          return (
            <path
              key={a.id}
              d={inkPath(a.data.points, scale)}
              fill="none"
              stroke={a.color}
              strokeWidth={a.data.width * scale}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          );
        }
        return null;
      })}
    </svg>
  );
}

type ControlsProps = PageAnnotations & {
  pageNumber: number;
  scale: number;
  textLayerRef: RefObject<HTMLDivElement | null>;
};

/** Sticky notes, and the surface that takes the pen, note and eraser tools. On top of the page. */
export function AnnotationControls({
  annotations,
  tool,
  color,
  actions,
  onCapture,
  pageNumber,
  scale,
  textLayerRef,
}: ControlsProps) {
  // The frame being dragged with the capture tool, in page points.
  const [frame, setFrame] = useState<Rect | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [stroke, setStroke] = useState<[number, number][] | null>(null);
  // The drag in progress, kept outside React state so every move sees the latest points.
  const dragRef = useRef<{ pointerId: number; points: [number, number][] } | null>(null);
  const [openNoteId, setOpenNoteId] = useState<number | null>(null);
  const erasedRef = useRef(new Set<number>());
  // A highlight or stroke clicked with the select tool, and where, to open its editor there.
  const [editing, setEditing] = useState<{ id: number; x: number; y: number } | null>(null);
  const editingAnnotation = editing ? annotations.find((a) => a.id === editing.id) : undefined;

  useEffect(() => {
    if (tool !== "select") return;
    const page = rootRef.current?.parentElement;
    if (!page) return;
    const onClick = (e: MouseEvent) => {
      // A drag that selected text, or a click on a link or note, is not a click on a mark.
      if (!window.getSelection()?.isCollapsed) return;
      if (e.target instanceof Element && e.target.closest("button")) return;
      const [x, y] = toPagePoint(e);
      const hit = [...annotations].reverse().find((a) => a.kind !== "note" && hitTest(a, x, y, 3 / scale));
      if (hit) setEditing({ id: hit.id, x, y });
    };
    page.addEventListener("click", onClick);
    return () => page.removeEventListener("click", onClick);
    // toPagePoint only depends on scale.
  }, [tool, annotations, scale]);

  const toPagePoint = (e: { clientX: number; clientY: number }): [number, number] => {
    const box = rootRef.current!.getBoundingClientRect();
    return [(e.clientX - box.left) / scale, (e.clientY - box.top) / scale];
  };

  // With the highlighter, selecting text marks it as soon as the mouse is released.
  useEffect(() => {
    if (tool !== "highlight") return;
    const onPointerUp = () => {
      // Let the browser finish the selection first.
      window.setTimeout(() => {
        const layer = textLayerRef.current;
        const root = rootRef.current;
        const selection = window.getSelection();
        if (!layer || !root || !selection || selection.isCollapsed || selection.rangeCount === 0) return;
        const marked = selectedPart(selection.getRangeAt(0), layer, root.getBoundingClientRect(), scale);
        if (!marked) return;
        void actions.create({
          kind: "highlight",
          pageNumber,
          color,
          data: { rects: marked.rects },
          text: marked.text,
        });
        // Cleared a moment later, so every page of a selection across pages reads it first.
        window.setTimeout(() => selection.removeAllRanges(), 0);
      }, 0);
    };
    window.addEventListener("pointerup", onPointerUp);
    return () => window.removeEventListener("pointerup", onPointerUp);
  }, [tool, color, scale, pageNumber, actions, textLayerRef]);

  const eraseAt = (x: number, y: number) => {
    // A few screen pixels of slack, whatever the zoom.
    const tolerance = 6 / scale;
    for (const a of annotations) {
      if (erasedRef.current.has(a.id) || !hitTest(a, x, y, tolerance)) continue;
      erasedRef.current.add(a.id);
      void actions.remove(a);
    }
  };

  const surfaceActive = tool === "pen" || tool === "eraser" || tool === "note" || tool === "capture";

  return (
    <div ref={rootRef} className="pointer-events-none absolute inset-0">
      {annotations.map((a) =>
        a.kind === "note" ? (
          <NoteMarker
            key={a.id}
            note={a}
            scale={scale}
            open={openNoteId === a.id}
            onOpenChange={(open) => setOpenNoteId(open ? a.id : null)}
            actions={actions}
          />
        ) : null,
      )}

      {surfaceActive && (
        <div
          className={cn(
            "pointer-events-auto absolute inset-0 touch-none select-none",
            // Notes stay clickable while placing notes, but the pen and eraser go over them.
            tool === "note" ? "z-20 cursor-copy" : "z-40",
            (tool === "pen" || tool === "capture") && "cursor-crosshair",
            tool === "eraser" && "cursor-cell",
          )}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            // Without this the browser may start selecting text or dragging the current
            // selection, and then stops sending the moves the stroke needs.
            if (tool !== "note") {
              e.preventDefault();
              window.getSelection()?.removeAllRanges();
            }
            const [x, y] = toPagePoint(e);
            if (tool === "note") {
              // A click beside an open note only closes it, rather than also adding another.
              // (Only a note that is still there counts: one that was removed while open must
              // not keep new notes from being placed.)
              if (annotations.some((a) => a.id === openNoteId)) return;
              const size = NOTE_SIZE_PT;
              void actions
                .create({ kind: "note", pageNumber, color, data: { x: x - size / 2, y: y - size / 2 }, text: "" })
                .then((created) => created && setOpenNoteId(created.id));
              return;
            }
            // Keeps receiving moves when the pointer leaves the page mid-stroke.
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // Without capture the stroke still works while the pointer stays on the page.
            }
            dragRef.current = { pointerId: e.pointerId, points: [[x, y]] };
            if (tool === "pen") setStroke([[x, y]]);
            else if (tool === "capture") setFrame({ x, y, width: 0, height: 0 });
            else {
              erasedRef.current = new Set();
              eraseAt(x, y);
            }
          }}
          onPointerMove={(e) => {
            const drag = dragRef.current;
            if (!drag || drag.pointerId !== e.pointerId) return;
            const [x, y] = toPagePoint(e);
            if (tool === "capture") {
              const [sx, sy] = drag.points[0];
              setFrame({ x: Math.min(sx, x), y: Math.min(sy, y), width: Math.abs(x - sx), height: Math.abs(y - sy) });
              return;
            }
            if (tool === "pen") {
              const [lx, ly] = drag.points[drag.points.length - 1];
              // Skip points too close to the last one; they add size without changing the line.
              if (Math.hypot(x - lx, y - ly) < 0.75) return;
              drag.points.push([x, y]);
              setStroke([...drag.points]);
            } else if (tool === "eraser") eraseAt(x, y);
          }}
          onPointerUp={(e) => {
            const drag = dragRef.current;
            if (!drag || drag.pointerId !== e.pointerId) return;
            dragRef.current = null;
            if (tool === "capture") {
              const canvas = rootRef.current?.parentElement?.querySelector("canvas");
              const capture = canvas && frame ? capturePage(canvas, pageNumber, frame, scale) : null;
              setFrame(null);
              // A click without a drag frames nothing, and is ignored.
              if (capture) onCapture(capture);
              return;
            }
            if (tool !== "pen") return;
            const points = drag.points.map(([x, y]) => [round(x), round(y)] as [number, number]);
            setStroke(null);
            void actions.create({ kind: "ink", pageNumber, color, data: { width: PEN_WIDTH_PT, points }, text: null });
          }}
          onPointerCancel={() => {
            dragRef.current = null;
            setFrame(null);
            setStroke(null);
          }}
        />
      )}

      {editing && editingAnnotation && (
        <MarkEditor
          key={editing.id}
          annotation={editingAnnotation}
          left={editing.x * scale}
          top={editing.y * scale}
          actions={actions}
          onClose={() => setEditing(null)}
        />
      )}

      {frame && (
        <div
          className="pointer-events-none absolute z-50 border-2 border-dashed border-blue-500 bg-blue-500/10"
          style={{ left: frame.x * scale, top: frame.y * scale, width: frame.width * scale, height: frame.height * scale }}
        />
      )}

      {stroke && (
        <svg className="pointer-events-none absolute inset-0 z-50 h-full w-full" aria-hidden>
          <path
            d={inkPath(stroke, scale)}
            fill="none"
            stroke={color}
            strokeWidth={PEN_WIDTH_PT * scale}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
    </div>
  );
}

/** Color, comment and delete for a highlight or pen stroke, opened by clicking it. */
function MarkEditor({
  annotation,
  left,
  top,
  actions,
  onClose,
}: {
  annotation: Annotation;
  left: number;
  top: number;
  actions: PageAnnotations["actions"];
  onClose: () => void;
}) {
  const isHighlight = annotation.kind === "highlight";
  const savedComment = annotation.kind === "highlight" ? (annotation.data.comment ?? "") : "";
  const [comment, setComment] = useState(savedComment);
  // The color picked here, known at once. The annotation itself only shows it once saving has
  // answered, and a comment saved before that would put the old color back.
  const [color, setColor] = useState(annotation.color);
  const palette = isHighlight ? TOOL_COLORS.highlight : TOOL_COLORS.pen;

  function saveComment() {
    if (annotation.kind === "highlight" && comment.trim() !== savedComment) {
      const trimmed = comment.trim();
      void actions.update(annotation, {
        ...annotation,
        color,
        data: { ...annotation.data, comment: trimmed === "" ? undefined : trimmed },
      });
    }
  }
  const closed = useRef(false);
  function close() {
    closed.current = true;
    onClose();
    saveComment();
  }
  useSaveWhenRemoved(() => !closed.current && saveComment());

  return (
    <Popover.Root open onOpenChange={(open) => !open && close()}>
      <Popover.Anchor asChild>
        <span className="absolute" style={{ left, top }} />
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="start"
          sideOffset={8}
          className="bg-popover text-popover-foreground z-50 flex w-64 flex-col gap-2 rounded-md border p-2 shadow-lg"
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) close();
          }}
        >
          {isHighlight && annotation.text && (
            <p className="text-muted-foreground line-clamp-3 text-xs">“{annotation.text}”</p>
          )}
          <div className="flex items-center gap-1.5" role="group" aria-label="色">
            {palette.map((c) => (
              <ColorSwatch
                key={c}
                color={c}
                selected={color === c}
                size="size-5"
                onSelect={() => {
                  if (color === c) return;
                  setColor(c);
                  void actions.update(annotation, { ...annotation, color: c });
                }}
              />
            ))}
            <Button
              variant="ghost"
              size="icon-xs"
              className="ml-auto"
              aria-label={isHighlight ? "マーカーを削除" : "手書きを削除"}
              onClick={() => {
                closed.current = true;
                onClose();
                void actions.remove(annotation);
              }}
            >
              <Trash2 />
            </Button>
          </div>
          {isHighlight && (
            <textarea
              aria-label="コメント"
              placeholder="コメントを書く…"
              className="border-input bg-background min-h-16 resize-y rounded-md border p-2 text-sm"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
            />
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/**
 * Runs `save` when the editor is taken off the screen without being closed. In continuous
 * scroll a page that is scrolled far enough away is removed, and what was being typed on it
 * would go with it.
 */
function useSaveWhenRemoved(save: () => void) {
  const latest = useRef(save);
  latest.current = save;
  const onScreen = useRef(false);
  useEffect(() => {
    onScreen.current = true;
    return () => {
      onScreen.current = false;
      // Only when it is really gone. While developing, React takes every new component off
      // and puts it straight back to find mistakes: a note that appeared already open was
      // "saved" at that moment, found empty, and deleted as soon as it was placed.
      queueMicrotask(() => {
        if (!onScreen.current) latest.current();
      });
    };
  }, []);
}

function NoteMarker({
  note,
  scale,
  open,
  onOpenChange,
  actions,
}: {
  note: Extract<Annotation, { kind: "note" }>;
  scale: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actions: PageAnnotations["actions"];
}) {
  const [draft, setDraft] = useState(note.text ?? "");
  const size = NOTE_SIZE_PT * scale;

  useEffect(() => {
    if (open) setDraft(note.text ?? "");
  }, [open, note.text]);

  function save() {
    // A note left empty is removed, so a stray click does not leave a blank note behind.
    if (draft.trim() === "") void actions.remove(note);
    else if (draft !== (note.text ?? "")) void actions.update(note, { ...note, text: draft });
  }
  const editing = useRef(open);
  editing.current = open;
  function close() {
    editing.current = false;
    onOpenChange(false);
    save();
  }
  useSaveWhenRemoved(() => editing.current && save());

  return (
    <Popover.Root open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={note.text ? `付箋: ${note.text}` : "空の付箋"}
          title={note.text ?? undefined}
          className="pointer-events-auto absolute z-30 flex items-center justify-center rounded-sm shadow-md ring-1 ring-black/20"
          style={{ left: note.data.x * scale, top: note.data.y * scale, width: size, height: size, background: note.color }}
        >
          <StickyNote className="text-black/70" style={{ width: size * 0.65, height: size * 0.65 }} />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="right"
          align="start"
          sideOffset={6}
          className="bg-popover text-popover-foreground z-50 flex w-64 flex-col gap-2 rounded-md border p-2 shadow-lg"
          onKeyDown={(e) => {
            // Cmd+Enter closes and saves, as in many note apps.
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) close();
          }}
        >
          <textarea
            autoFocus
            aria-label="付箋"
            placeholder="メモを書く…"
            className="border-input bg-background min-h-24 resize-y rounded-md border p-2 text-sm"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <div className="flex items-center justify-between">
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="付箋を削除"
              onClick={() => {
                editing.current = false;
                onOpenChange(false);
                void actions.remove(note);
              }}
            >
              <Trash2 />
            </Button>
            <Button size="xs" onClick={close}>
              完了
            </Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/**
 * The part of a selection that is on this page: one box per line in page points, and its text.
 * Boxes come from the selected text itself, not from the layer's other elements, so dragging
 * past the last line does not mark the empty rest of the page.
 */
function selectedPart(
  range: Range,
  layer: HTMLElement,
  pageBox: DOMRect,
  scale: number,
): { rects: Rect[]; text: string } | null {
  if (!range.intersectsNode(layer)) return null;
  const part = range.cloneRange();
  if (!layer.contains(part.startContainer)) part.setStart(layer, 0);
  if (!layer.contains(part.endContainer)) part.setEnd(layer, layer.childNodes.length);

  const rects: Rect[] = [];
  const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!part.intersectsNode(node)) continue;
    const piece = document.createRange();
    piece.selectNodeContents(node);
    if (node === part.startContainer) piece.setStart(node, part.startOffset);
    if (node === part.endContainer) piece.setEnd(node, part.endOffset);
    for (const r of piece.getClientRects()) {
      if (r.width < 0.5 || r.height < 0.5) continue;
      rects.push({
        x: round((r.left - pageBox.left) / scale),
        y: round((r.top - pageBox.top) / scale),
        width: round(r.width / scale),
        height: round(r.height / scale),
      });
    }
  }
  const text = part.toString().replace(/\s+/g, " ").trim();
  return rects.length === 0 ? null : { rects: mergeLineRects(rects), text };
}

/** Two decimals of a point is far finer than the eye can see, and keeps the stored JSON small. */
function round(n: number): number {
  return Math.round(n * 100) / 100;
}
