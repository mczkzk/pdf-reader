import { useState } from "react";

import { cn } from "@/lib/utils";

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
  className?: string;
  children: React.ReactNode;
};

/** A side pane whose width the reader sets by dragging its inner edge. Double-click resets it. */
export function ResizablePane({ side, storageKey, label, minWidth, maxWidth, defaultWidth, className, children }: Props) {
  const clamp = (w: number) => Math.min(Math.max(w, minWidth), maxWidth);
  const [width, setWidth] = useState(() => {
    const saved = Number(localStorage.getItem(storageKey));
    return Number.isFinite(saved) && saved > 0 ? clamp(saved) : defaultWidth;
  });

  function startResize(e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startWidth = width;
    let latest = startWidth;
    const onMove = (move: PointerEvent) => {
      // A right-side pane grows when its left edge is dragged to the left.
      const moved = side === "left" ? move.clientX - startX : startX - move.clientX;
      latest = clamp(startWidth + moved);
      setWidth(latest);
    };
    const onUp = () => {
      handle.removeEventListener("pointermove", onMove);
      localStorage.setItem(storageKey, String(latest));
    };
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp, { once: true });
  }

  return (
    <aside
      className={cn(
        "bg-sidebar text-sidebar-foreground relative flex h-full shrink-0 flex-col",
        side === "left" ? "border-r" : "border-l",
        className,
      )}
      style={{ width }}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={label}
        aria-valuenow={width}
        aria-valuemin={minWidth}
        aria-valuemax={maxWidth}
        className={cn(
          "hover:bg-primary/20 absolute inset-y-0 z-20 w-2 cursor-col-resize",
          side === "left" ? "-right-1" : "-left-1",
        )}
        onPointerDown={startResize}
        onDoubleClick={() => {
          setWidth(defaultWidth);
          localStorage.setItem(storageKey, String(defaultWidth));
        }}
      />
      {children}
    </aside>
  );
}
