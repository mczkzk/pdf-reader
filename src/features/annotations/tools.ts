// "capture" marks nothing: it frames part of a page to ask an outside AI about.
export type Tool = "select" | "highlight" | "pen" | "note" | "eraser" | "capture";

/** The tools that leave something on the page, each with its own colors. */
export type MarkingTool = "highlight" | "pen" | "note";

export const TOOL_COLORS: Record<MarkingTool, string[]> = {
  highlight: ["#facc15", "#4ade80", "#f472b6", "#60a5fa"],
  pen: ["#dc2626", "#2563eb", "#111827", "#16a34a"],
  note: ["#facc15", "#f472b6", "#60a5fa", "#4ade80"],
};

export const PEN_WIDTH_PT = 2;

export function isMarkingTool(tool: Tool): tool is MarkingTool {
  return tool === "highlight" || tool === "pen" || tool === "note";
}
