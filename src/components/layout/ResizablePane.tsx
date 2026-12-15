import { useEffect, useState } from "react";

import { clamp, cn } from "@/lib/utils";

type Props = {
  /** Which edge the pane is on. Its handle is on the opposite edge, facing the page. */
  side: "left" | "right";
  /** Where the width is remembered. A window size preference, not reading data, so it lives in
   * the web view's storage rather than the library database. */
  storageKey: string;
  label: string;
  minWidth: number;
  maxWidth: number;
  defaultWidth: number;
  open: boolean;
  /** What the closed pane shows on its strip: the buttons that open it. */
  strip: React.ReactNode;
  children: React.ReactNode;
};

// A closed pane stays in sight as a strip this wide, so what can be opened is always where it
// will open.
const STRIP_WIDTH_PX = 36;
const SLIDE_MS = 200;
// In a window too narrow for every open pane at its own width, panes give way before the page
// between them does, down to a fifth of the window, within these bounds. Below the upper one a
// pane's own content breaks apart (words stood on end); the lower one is what still fits three
// panes and the page into the smallest window.
const SQUEEZED_MIN_PX = 160;
const SQUEEZED_COMFORTABLE_PX = 220;
const SQUEEZED_MIN = `clamp(${SQUEEZED_MIN_PX}px, 20vw, ${SQUEEZED_COMFORTABLE_PX}px)`;

/**
 * A side pane that slides open and shut, and whose width the reader sets by dragging its inner
 * edge (double-click resets it). Closed, it is a narrow strip to click.
 */
export function ResizablePane({ side, storageKey, label, minWidth, maxWidth, defaultWidth, open, strip, children }: Props) {
  const fit = (w: number) => clamp(w, minWidth, maxWidth);
  const [width, setWidth] = useState(() => {
    const saved = Number(localStorage.getItem(storageKey));
    return Number.isFinite(saved) && saved > 0 ? fit(saved) : defaultWidth;
  });
  const [dragging, setDragging] = useState(false);
  // The content stays while the pane slides shut, and is gone once it is.
  const [contentShown, setContentShown] = useState(open);
  useEffect(() => {
    if (open) {
      setContentShown(true);
      return;
    }
    const timer = setTimeout(() => setContentShown(false), SLIDE_MS);
    return () => clearTimeout(timer);
  }, [open]);
  // Open and done sliding. Only then may the content follow a squeezed pane: while sliding it
  // keeps its full width, so it moves into view instead of being laid out anew every frame.
  const [settled, setSettled] = useState(open);
  useEffect(() => {
    if (!open) {
      setSettled(false);
      return;
    }
    const timer = setTimeout(() => setSettled(true), SLIDE_MS);
    return () => clearTimeout(timer);
  }, [open]);

  function startResize(e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    // From the width the pane really has: in a narrow window it is narrower than the one it
    // remembers, and the edge must start under the pointer.
    const pane = handle.closest("aside");
    const startWidth = pane?.getBoundingClientRect().width ?? width;
    // No wider than the page beside it can give: down to the width it keeps for itself (its
    // flex basis). Past that the pane would only push its neighbors narrower, and its content
    // would slide out of sight at its outer edge while the handle stood still.
    const pageColumn = pane?.parentElement?.querySelector(":scope > main");
    const pageStyle = pageColumn && getComputedStyle(pageColumn);
    const pageKeeps = pageStyle ? parseFloat(pageStyle.flexBasis) || parseFloat(pageStyle.minWidth) || 0 : 0;
    const room = pageColumn ? Math.max(0, pageColumn.getBoundingClientRect().width - pageKeeps) : Infinity;
    const widest = Math.max(minWidth, Math.min(maxWidth, startWidth + room));
    const squeezed = startWidth < width - 1;
    // Stays empty for a press without a move, which must not change the remembered width.
    let latest: number | null = null;
    setDragging(true);
    const onMove = (move: PointerEvent) => {
      // A right-side pane grows when its left edge is dragged to the left.
      const moved = side === "left" ? move.clientX - startX : startX - move.clientX;
      // A pane the window has already squeezed cannot get wider. Taking its squeezed width
      // as the new one would only hand the difference to its neighbors: the reader pulled this
      // edge and another column grew.
      if (squeezed && moved >= 0) return;
      latest = clamp(startWidth + moved, minWidth, widest);
      setWidth(latest);
    };
    const onEnd = () => {
      handle.removeEventListener("pointermove", onMove);
      if (latest !== null) localStorage.setItem(storageKey, String(latest));
      setDragging(false);
    };
    handle.addEventListener("pointermove", onMove);
    // Not `pointerup`: this also comes when the drag is cut short (the pane closed by its
    // shortcut in mid-drag, the system taking the pointer), which would leave it "dragging".
    handle.addEventListener("lostpointercapture", onEnd, { once: true });
  }

  return (
    <aside
      className={cn(
        "bg-sidebar text-sidebar-foreground relative h-full overflow-hidden",
        side === "left" ? "border-r" : "border-l",
        // Following the pointer while dragging must not lag behind it.
        !dragging && "transition-[width] ease-out motion-reduce:transition-none",
      )}
      style={{
        width: open ? width : STRIP_WIDTH_PX,
        minWidth: open ? SQUEEZED_MIN : STRIP_WIDTH_PX,
        // Far more willing to shrink than the page, so in a window too narrow for everything
        // the panes get narrower before the page does.
        flexShrink: 1000,
        // None at all while dragging. Leaving the class out is not enough: a duration alone
        // applies to every property, so the pane trailed behind its own content and a gap
        // opened beside it.
        transitionDuration: dragging ? "0ms" : `${SLIDE_MS}ms`,
      }}
    >
      {contentShown ? (
        // Kept at its full width and pinned to the outer edge, so it slides out of view
        // instead of being squeezed.
        <div
          className={cn("absolute inset-y-0 flex flex-col", side === "left" ? "right-0" : "left-0")}
          style={{ width, maxWidth: settled ? `max(100%, ${SQUEEZED_MIN_PX}px)` : undefined }}
        >
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label={label}
            aria-valuenow={width}
            aria-valuemin={minWidth}
            aria-valuemax={maxWidth}
            className={cn(
              "hover:bg-primary/20 absolute inset-y-0 z-20 w-1.5 cursor-col-resize",
              // Stays marked for the whole drag, also when the pointer runs ahead of it.
              dragging && "bg-primary/20",
              side === "left" ? "right-0" : "left-0",
            )}
            onPointerDown={startResize}
            onDoubleClick={() => {
              setWidth(defaultWidth);
              localStorage.setItem(storageKey, String(defaultWidth));
            }}
          />
          {children}
        </div>
      ) : (
        strip
      )}
    </aside>
  );
}
