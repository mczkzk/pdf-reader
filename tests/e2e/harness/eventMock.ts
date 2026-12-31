// Stands in for the app's own events (@tauri-apps/api/event). Tests send one with
// `window.sendAppEvent(name, payload)`.
type Handler = (event: { payload: never }) => void;
const handlers = new Map<string, Set<Handler>>();

Object.assign(window, { sendAppEvent: send });

function send(name: string, payload?: unknown) {
  handlers.get(name)?.forEach((handler) => handler({ payload: payload as never }));
}

export async function emit(name: string, payload?: unknown): Promise<void> {
  send(name, payload);
}

export async function listen<T>(name: string, handler: (event: { payload: T }) => void): Promise<() => void> {
  if (!handlers.has(name)) handlers.set(name, new Set());
  handlers.get(name)!.add(handler as Handler);
  return () => handlers.get(name)!.delete(handler as Handler);
}
