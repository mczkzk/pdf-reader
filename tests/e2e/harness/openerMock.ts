// Stands in for @tauri-apps/plugin-opener: web links are recorded instead of opened.
const testWindow = window as unknown as { opened: string[] };
testWindow.opened = [];

export async function openUrl(url: string): Promise<void> {
  testWindow.opened.push(url);
}
