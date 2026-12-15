// Stands in for files dragged onto the window (@tauri-apps/api/webview). Tests play the three
// moments with `window.dragFiles("enter" | "drop" | "leave", paths)`.
type DragDropPayload = { type: "enter" | "drop"; paths: string[] } | { type: "leave" };
type Handler = (event: { payload: DragDropPayload }) => void;

const handlers = new Set<Handler>();

Object.assign(window, {
  dragFiles: (type: "enter" | "drop" | "leave", paths: string[] = []) => {
    const payload: DragDropPayload = type === "leave" ? { type } : { type, paths };
    handlers.forEach((handler) => handler({ payload }));
  },
});

export function getCurrentWebview() {
  return {
    async onDragDropEvent(handler: Handler): Promise<() => void> {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
  };
}
