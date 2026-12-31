// The text layer on screen holds the page text in many small pieces. These helpers convert
// between a position in the page's joined text (as built by `getPageText`: every piece, plus a
// space where a line ends) and a spot in those pieces, for highlighting and for hovering.

type Piece = { node: Text; start: number };
export type TextLayerMap = { text: string; pieces: Piece[] };

export function mapTextLayer(container: HTMLElement): TextLayerMap {
  const pieces: Piece[] = [];
  let text = "";
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof Text) {
      pieces.push({ node, start: text.length });
      text += node.data;
    } else if (node instanceof HTMLBRElement) {
      text += " ";
    }
  }
  return { text, pieces };
}

/**
 * A range covering characters `start` to `end` of the joined text, or `null` if they cannot be
 * placed. Line ends are a space that exists in no node; an edge there moves to the text before it.
 */
export function rangeBetween({ pieces }: TextLayerMap, start: number, end: number): Range | null {
  const locate = (offset: number, isEnd: boolean) => {
    for (let i = pieces.length - 1; i >= 0; i--) {
      const { node, start: pieceStart } = pieces[i];
      const inside = isEnd ? offset > pieceStart && offset <= pieceStart + node.data.length : offset >= pieceStart;
      if (inside && offset - pieceStart <= node.data.length) return { node, offset: offset - pieceStart };
    }
    return null;
  };
  const from = locate(start, false);
  const to = locate(end, true);
  if (!from || !to) return null;
  const range = document.createRange();
  range.setStart(from.node, from.offset);
  range.setEnd(to.node, to.offset);
  return range;
}

/** The position in the joined text of a spot inside the layer, or `null` if it is not in it. */
export function offsetOf({ pieces }: TextLayerMap, node: Node, offset: number): number | null {
  const piece = pieces.find((p) => p.node === node);
  return piece ? piece.start + offset : null;
}

/**
 * The position of a selection's edge. Dragged into the empty part of the page, it is not in a
 * text but between two pieces: then the end is where the text before it ends, and the start
 * where the text after it begins.
 */
export function edgeOf(map: TextLayerMap, range: Range, edge: "start" | "end"): number | null {
  const inText =
    edge === "start"
      ? offsetOf(map, range.startContainer, range.startOffset)
      : offsetOf(map, range.endContainer, range.endOffset);
  if (inText !== null) return inText;
  const selected = map.pieces.filter((p) => range.intersectsNode(p.node));
  const piece = edge === "start" ? selected[0] : selected[selected.length - 1];
  if (!piece) return null;
  return edge === "start" ? piece.start : piece.start + piece.node.data.length;
}

/** The text spot under a screen point, using whichever method the browser offers. */
export function caretAt(x: number, y: number): { node: Node; offset: number } | null {
  const withPosition = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  };
  if (withPosition.caretPositionFromPoint) {
    const position = withPosition.caretPositionFromPoint(x, y);
    return position ? { node: position.offsetNode, offset: position.offset } : null;
  }
  const range = document.caretRangeFromPoint?.(x, y);
  return range ? { node: range.startContainer, offset: range.startOffset } : null;
}
