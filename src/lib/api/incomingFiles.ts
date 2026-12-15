import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";

import { call } from "./commands";

// Mirrors `FILES_OPENED_EVENT` in src-tauri/src/commands.rs.
const FILES_OPENED_EVENT = "files-opened";

type Handlers = {
  /** Files handed to the app from outside: opened with it from Finder, or dropped on the window. */
  onFiles: (paths: string[]) => void;
  /** Whether files are being held over the window right now. */
  onHover: (hovering: boolean) => void;
};

// Taking the opened files from the Rust side empties its list, so files taken for a watcher
// that has stopped in the meantime (React mounts twice in development) wait here for the next.
const waiting: string[] = [];
let deliver: ((paths: string[]) => void) | null = null;

function handOver(paths: string[]) {
  waiting.push(...paths);
  if (deliver !== null && waiting.length > 0) deliver(waiting.splice(0));
}

/** Watches for files given to the app from outside. Returns how to stop watching. */
export function watchIncomingFiles({ onFiles, onHover }: Handlers): () => void {
  let stopped = false;
  const stops: (() => void)[] = [];
  const keep = (stop: () => void) => (stopped ? stop() : stops.push(stop));
  deliver = onFiles;

  const takeOpened = () =>
    call("take_opened_files", {}).then(handOver, (e) => console.error("Could not take the files opened with the app", e));
  void listen(FILES_OPENED_EVENT, takeOpened).then(keep);
  // The app may have been started by opening a file, before anything here was listening.
  void takeOpened();

  void getCurrentWebview()
    .onDragDropEvent(({ payload }) => {
      if (payload.type === "enter") onHover(true);
      else if (payload.type === "leave") onHover(false);
      else if (payload.type === "drop") {
        onHover(false);
        handOver(payload.paths);
      }
    })
    .then(keep);

  return () => {
    stopped = true;
    if (deliver === onFiles) deliver = null;
    stops.forEach((stop) => stop());
  };
}
