import type { Annotation, Rect } from "@/lib/api/annotations";
import { clamp } from "@/lib/utils";

export const NOTE_SIZE_PT = 18;

/**
 * Joins the boxes the browser gives for selected text into one box per line, so overlapping
 * pieces are not painted twice (which would show as darker spots).
 */
export function mergeLineRects(rects: Rect[]): Rect[] {
  const sorted = [...rects].sort((a, b) => a.y - b.y || a.x - b.x);
  const lines: Rect[] = [];
  for (const r of sorted) {
    const last = lines[lines.length - 1];
    const sameLine = last && Math.abs(last.y - r.y) < r.height * 0.5 && Math.abs(last.height - r.height) < r.height * 0.5;
    if (sameLine && r.x <= last.x + last.width + 2) {
      const right = Math.max(last.x + last.width, r.x + r.width);
      const top = Math.min(last.y, r.y);
      const bottom = Math.max(last.y + last.height, r.y + r.height);
      Object.assign(last, { x: Math.min(last.x, r.x), y: top, width: right - Math.min(last.x, r.x), height: bottom - top });
    } else {
      lines.push({ ...r });
    }
  }
  return lines;
}

/** Whether a point (in page points) touches an annotation, with `tolerance` points of slack. */
export function hitTest(annotation: Annotation, x: number, y: number, tolerance: number): boolean {
  switch (annotation.kind) {
    case "highlight":
      return annotation.data.rects.some(
        (r) => x >= r.x - tolerance && x <= r.x + r.width + tolerance && y >= r.y - tolerance && y <= r.y + r.height + tolerance,
      );
    case "note": {
      const { x: nx, y: ny } = annotation.data;
      return x >= nx - tolerance && x <= nx + NOTE_SIZE_PT + tolerance && y >= ny - tolerance && y <= ny + NOTE_SIZE_PT + tolerance;
    }
    case "ink": {
      const { points, width } = annotation.data;
      const reach = width / 2 + tolerance;
      if (points.length === 1) return Math.hypot(points[0][0] - x, points[0][1] - y) <= reach;
      for (let i = 1; i < points.length; i++) {
        if (distanceToSegment(x, y, points[i - 1], points[i]) <= reach) return true;
      }
      return false;
    }
  }
}

function distanceToSegment(x: number, y: number, [ax, ay]: [number, number], [bx, by]: [number, number]): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  // Where along the segment the closest point lies, from 0 (start) to 1 (end).
  const t = lengthSquared === 0 ? 0 : clamp(((x - ax) * dx + (y - ay) * dy) / lengthSquared, 0, 1);
  return Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
}

export function inkPath(points: [number, number][], scale: number): string {
  // A single point (a click with the pen) is drawn as a dot: a line of zero length with round
  // ends. A lone "move to" with no line would draw nothing at all.
  if (points.length === 1) points = [points[0], points[0]];
  return points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${(x * scale).toFixed(1)} ${(y * scale).toFixed(1)}`).join(" ");
}
