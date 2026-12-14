// Stands in for the system clipboard (@tauri-apps/plugin-clipboard-manager): what the app copies
// is kept on `window` for the tests to read.
const testWindow = window as unknown as { copied: { text?: string; image?: { width: number; height: number } }[] };
testWindow.copied = [];

export async function writeText(text: string): Promise<void> {
  testWindow.copied.push({ text });
}

export async function writeImage(image: { width: number; height: number }): Promise<void> {
  testWindow.copied.push({ image: { width: image.width, height: image.height } });
}
