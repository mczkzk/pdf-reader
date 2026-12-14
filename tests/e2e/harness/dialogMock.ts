// Stands in for the system dialogs (@tauri-apps/plugin-dialog). Tests set what the next dialog
// answers on `window`, and read back what it was asked.
const testWindow = window as unknown as {
  nextPick?: string | null;
  nextSave?: string | null;
  confirmAnswer?: boolean;
  lastConfirm?: unknown;
};

export async function open(): Promise<string | null> {
  return testWindow.nextPick ?? null;
}

export async function save(): Promise<string | null> {
  return testWindow.nextSave ?? null;
}

export async function confirm(message: string, options: object): Promise<boolean> {
  testWindow.lastConfirm = { message, ...options };
  return testWindow.confirmAnswer ?? false;
}
