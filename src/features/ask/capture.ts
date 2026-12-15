import type { Rect } from "@/lib/api/annotations";

import type { Capture } from "./services";

/**
 * Cuts a rectangle (in page points) out of a drawn page, at the sharpness it is drawn with.
 * Marks added by the reader (highlights, pen) are in other layers and are not included.
 */
export function capturePage(canvas: HTMLCanvasElement, pageNumber: number, rect: Rect, scale: number): Capture | null {
  // The canvas holds more pixels than its size on screen (sharp on Retina displays).
  const pixelsPerPoint = (canvas.width / canvas.clientWidth) * scale;
  // Only the part of the frame that is on the page, on every side: a frame dragged past an
  // edge must not slide over to take in a part that was not framed.
  const x = Math.max(0, Math.round(rect.x * pixelsPerPoint));
  const y = Math.max(0, Math.round(rect.y * pixelsPerPoint));
  const width = Math.min(canvas.width, Math.round((rect.x + rect.width) * pixelsPerPoint)) - x;
  const height = Math.min(canvas.height, Math.round((rect.y + rect.height) * pixelsPerPoint)) - y;
  if (width < 8 || height < 8) return null;

  const cut = document.createElement("canvas");
  cut.width = width;
  cut.height = height;
  const context = cut.getContext("2d");
  if (!context) return null;
  context.drawImage(canvas, x, y, width, height, 0, 0, width, height);
  return { pageNumber, width, height, rgba: context.getImageData(0, 0, width, height).data, previewUrl: cut.toDataURL("image/png") };
}

/** A whole drawn page as a picture. */
export function captureWholePage(canvas: HTMLCanvasElement, pageNumber: number): Capture | null {
  const context = canvas.getContext("2d");
  if (!context || canvas.width === 0) return null;
  const { width, height } = canvas;
  return { pageNumber, width, height, rgba: context.getImageData(0, 0, width, height).data, previewUrl: "" };
}

/** A captured picture as PNG bytes, for copying it as a file. */
export async function captureAsPng(capture: Capture): Promise<Uint8Array> {
  const canvas = document.createElement("canvas");
  canvas.width = capture.width;
  canvas.height = capture.height;
  canvas.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(capture.rgba), capture.width, capture.height), 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("画像にできませんでした");
  return new Uint8Array(await blob.arrayBuffer());
}
