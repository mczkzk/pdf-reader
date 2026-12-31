/*
 * Follows `TextLayerBuilder` of PDF.js (web/pdf_viewer.mjs).
 * Copyright 2012 Mozilla Foundation. Licensed under the Apache License, Version 2.0:
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * While text is being selected, an element of its own fills the empty part of the page
 * (`.endOfContent` in textLayer.css). The browser takes the pointer over it for the place where
 * that element stands among the words. Left at the end of the page, that is everything down to
 * there, as soon as the pointer passes the last letter of a line. So it is moved along, next to
 * the word the selection has reached. (`onPointerMove` is this app's own.)
 */

const ends = new Map<HTMLElement, HTMLElement>();
let selecting = false;
let previous: Range | null = null;

/** Gives a page's text its filling element. Returns what takes it away again. */
export function keepSelectionTidy(layer: HTMLElement): () => void {
  const end = document.createElement("div");
  end.className = "endOfContent";
  layer.append(end);
  if (ends.size === 0) listen();
  ends.set(layer, end);
  return () => {
    ends.delete(layer);
    end.remove();
    if (ends.size === 0) stopListening();
  };
}

function listen() {
  document.addEventListener("pointerdown", onPointerDown);
  document.addEventListener("pointermove", onPointerMove);
  document.addEventListener("selectionchange", onSelectionChange);
  document.addEventListener("pointerup", onRelease);
  document.addEventListener("pointercancel", onRelease);
  window.addEventListener("blur", onRelease);
}

function stopListening() {
  document.removeEventListener("pointerdown", onPointerDown);
  document.removeEventListener("pointermove", onPointerMove);
  document.removeEventListener("selectionchange", onSelectionChange);
  document.removeEventListener("pointerup", onRelease);
  document.removeEventListener("pointercancel", onRelease);
  window.removeEventListener("blur", onRelease);
  onRelease();
}

function onPointerDown(e: PointerEvent) {
  const layer = e.target instanceof Element ? e.target.closest<HTMLElement>(".textLayer") : null;
  if (!layer || !ends.has(layer)) return;
  selecting = true;
  layer.classList.add("selecting");
}

/**
 * Beside the short last line of a paragraph, the pointer often got there from the line above
 * without touching the last one, which would be left out. Runs before the browser looks at what
 * is under the pointer.
 */
function onPointerMove(e: PointerEvent) {
  if (!selecting || !(e.target instanceof HTMLElement) || !e.target.classList.contains("endOfContent")) return;
  const layer = e.target.closest<HTMLElement>(".textLayer");
  const end = layer && ends.get(layer);
  if (!end) return;
  const { clientX: x, clientY: y } = e;
  let beside: { element: Element; box: DOMRect } | null = null;
  let above: DOMRect | null = null;
  for (const element of layer.querySelectorAll("span")) {
    if (!(element.firstChild instanceof Text) || element.textContent?.trim() === "") continue;
    const box = element.getBoundingClientRect();
    if (box.top <= y && box.bottom >= y) {
      if (box.right <= x && (!beside || box.right > beside.box.right)) beside = { element, box };
    } else if (box.bottom < y && box.left <= x && box.right >= x && (!above || box.bottom > above.bottom)) {
      above = box;
    }
  }
  // Only a line of the same column as the longer one above it, not one across the gap between
  // two columns.
  if (!beside || !above || beside.box.left > above.right || beside.box.right < above.left) return;
  if (beside.element.nextSibling === end) return;
  end.style.userSelect = "text";
  beside.element.after(end);
  // Laid out at once: the browser passes over an element that is not, and the selection would
  // stay as it was until the next move, which may not come.
  end.getBoundingClientRect();
}

function onRelease() {
  selecting = false;
  previous = null;
  for (const [layer, end] of ends) {
    if (layer.lastChild !== end) layer.append(end);
    end.style.userSelect = "";
    layer.classList.remove("selecting");
  }
}

function onSelectionChange() {
  const selection = document.getSelection();
  if (!selecting || !selection || selection.rangeCount === 0) return;
  const range = selection.getRangeAt(0);
  // A selection can run over several pages.
  for (const layer of ends.keys()) layer.classList.toggle("selecting", range.intersectsNode(layer));

  // Which of its two ends the pointer is moving: the one that is not where it was.
  const movesStart =
    previous !== null &&
    (range.compareBoundaryPoints(Range.END_TO_END, previous) === 0 ||
      range.compareBoundaryPoints(Range.START_TO_END, previous) === 0);
  previous = range.cloneRange();

  const reached = movesStart ? range.startContainer : lastNodeIn(range);
  const word = reached instanceof Text ? reached.parentElement : reached;
  const parent = word?.parentElement;
  const layer = parent?.closest<HTMLElement>(".textLayer");
  const end = layer && ends.get(layer);
  if (!parent || !word || !end || word === end) return;
  if ((movesStart ? word.previousSibling : word.nextSibling) === end) return;
  end.style.userSelect = "text";
  parent.insertBefore(end, movesStart ? word : word.nextSibling);
}

/** Where the range ends; at the very beginning of a node, that is in the one before it. */
function lastNodeIn(range: Range): Node | null {
  let node: Node | null = range.endContainer;
  if (range.endOffset > 0) return node;
  if (node instanceof Text) node = node.parentNode;
  do {
    while (node && !node.previousSibling) node = node.parentNode;
    node = node?.previousSibling ?? null;
  } while (node && !node.hasChildNodes());
  return node;
}
