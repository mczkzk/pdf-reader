// Stands in for the app's own events (@tauri-apps/api/event). Tests send one with
// `window.sendAppEvent(name)`.
const handlers = new Map<string, Set<() => void>>();

Object.assign(window, { sendAppEvent: (name: string) => handlers.get(name)?.forEach((handler) => handler()) });

export async function listen(name: string, handler: () => void): Promise<() => void> {
  if (!handlers.has(name)) handlers.set(name, new Set());
  handlers.get(name)!.add(handler);
  return () => handlers.get(name)!.delete(handler);
}
