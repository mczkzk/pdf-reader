import { emit, listen } from "@tauri-apps/api/event";

import type { ModelNote } from "@/lib/ai/translate";

import { call } from "./commands";

// Mirror `ENDED_EVENT` and `TURNED_EVENT` in src-tauri/src/kindle/mod.rs.
const ENDED_EVENT = "kindle-ended";
const TURNED_EVENT = "kindle-turned";

// Mirrors `TRANSLATING_EVENT` there. Rust sends it too, when the window is closed halfway.
const TRANSLATING_EVENT = "kindle-translating";

// These mirror the structs in src-tauri/src/kindle/recognize.rs.
/** A piece of a line, in pixels from the top left of the picture. */
export type RecognizedLine = { text: string; left: number; top: number; width: number; height: number };
export type RecognizedPage = { width: number; height: number; lines: RecognizedLine[] };

/** Opens the window that translates what Kindle shows, or brings it to the front. */
export async function openKindleWindow(): Promise<void> {
  await call("open_kindle_window", {});
}

/** Lets the reader pick the Kindle window. Its title, or `null` when they closed the chooser. */
export function pickKindleWindow(): Promise<string | null> {
  return call("pick_kindle_window", {});
}

/** The words on the page Kindle shows now. */
export function readKindlePage(): Promise<RecognizedPage> {
  return call("read_kindle_page", {});
}

export async function stopKindle(): Promise<void> {
  await call("stop_kindle", {});
}

/** For each paragraph its saved translations, one per sentence, or `null`. */
export function recallKindleTranslations(paragraphs: string[]): Promise<(string[] | null)[]> {
  return call("recall_kindle_translations", { paragraphs });
}

/** Saves a paragraph's translations. Of the English itself only a fingerprint is saved. */
export async function keepKindleTranslation(paragraph: string, model: string, translations: string[]): Promise<void> {
  await call("keep_kindle_translation", { paragraph, model, translations });
}

/** For each paragraph its saved notes, or `null` if none were written yet. */
export function recallKindleNotes(paragraphs: string[]): Promise<(ModelNote[] | null)[]> {
  return call("recall_kindle_notes", { paragraphs });
}

/** Saves the notes on a paragraph, also when there was nothing to explain. */
export async function keepKindleNotes(paragraph: string, model: string, notes: ModelNote[]): Promise<void> {
  await call("keep_kindle_notes", { paragraph, model, notes });
}

/** Calls back when the watching ended by itself: Kindle was closed, or it was stopped from the menu bar. */
export function watchKindleEnd(onEnd: () => void): () => void {
  const listening = listen(ENDED_EVENT, onEnd);
  return () => void listening.then((stop) => stop());
}

/** Calls back when Kindle shows something else: another page, or only a menu over the same one. */
export function watchKindleTurns(onTurn: () => void): () => void {
  const listening = listen(TURNED_EVENT, onTurn);
  return () => void listening.then((stop) => stop());
}

/** Tells the main window whether a Kindle page is being translated, so it leaves the AI to it. */
export function tellKindleTranslating(translating: boolean): void {
  void emit(TRANSLATING_EVENT, translating);
}

export function watchKindleTranslating(onChange: (translating: boolean) => void): () => void {
  const listening = listen<boolean>(TRANSLATING_EVENT, ({ payload }) => onChange(payload));
  return () => void listening.then((stop) => stop());
}
