<p align="center">
  <img src="src-tauri/icons/icon.png" alt="PDF Reader" width="128">
</p>

<h1 align="center">PDF Reader</h1>

> [!NOTE]
> This app is no longer developed. [Page Reader](https://github.com/mczkzk/page-reader), written anew in Swift, takes its place.

A local-first PDF reader for macOS, made for reading English books beside their Japanese translation. Translation, summaries and quick questions run on your own Mac, so the book never leaves the machine unless you press a button to ask an outside AI.

The interface is in Japanese.

## Features

- **Translation beside the page** - The page on screen, sentence by sentence. Pointing at a sentence on either side marks the other. Saved per page, and the next pages are translated ahead
- **Notes on hard English** - Short explanations of difficult expressions, for a learner around TOEIC 600
- **Chapter summaries** - Written in the background and shown at the top of the table of contents
- **Ask about the page** - Quick questions to the local AI about selected words or the page
- **Ask an outside AI** - Hand a page, a framed part or several pages to Claude, ChatGPT or Gemini as pictures. Only when you press the button
- **Kindle for Mac** - Translates the page Kindle shows, in a narrow window beside it, and follows as you turn pages. You pick the Kindle window in macOS's own chooser, so the app needs no Screen Recording permission. The text is read on your Mac. Only the translations and the notes on hard expressions are saved, not the pictures or the English text. Needs macOS 15.2 or later
- **Annotations** - Highlighter, pen, sticky notes, eraser, undo and redo, bookmarks, and a list of everything you marked
- **Reading aloud** - Sentence by sentence with the Mac's own voices, the sentence being read marked on the page
- **Getting around** - Search, thumbnails, table of contents, links, going back after a jump, and the page numbers printed in the book
- **Three page layouts** - One page, continuous scroll, or two pages side by side like an open book
- **Library** - Books are referenced, not copied. Covers, reading position, backup and restore, and an automatic daily backup

## How local it is

- No network access at runtime: no remote fonts, CDNs or telemetry
- The app itself only talks to [Ollama](https://ollama.com/) at `http://127.0.0.1:11434`. Models that Ollama would run on a server elsewhere are never offered
- Your library (annotations, translations, summaries) is one SQLite file in `~/Library/Application Support/io.github.mczkzk.pdf-reader/`

## Setup

**Requirements**: macOS, [Rust](https://rustup.rs/) (the version in `src-tauri/rust-toolchain.toml`, installed by rustup on first build), [Node.js](https://nodejs.org/) (the version in `.node-version`)

```bash
npm install
```

Translation uses macOS itself (macOS 26 or later, with English and Japanese downloaded under System Settings > General > Language & Region > Translation Languages). Summaries, notes on hard expressions and questions need [Ollama](https://ollama.com/) with at least one model pulled, which also translates where macOS cannot. Reading, searching and annotating work without either.

```bash
ollama pull qwen3:8b    # the model the app was built with; any other can be chosen in the AI column
```

## Usage

```bash
npm run tauri dev       # Development mode
npm run tauri build     # Build PDF Reader.app and a DMG
```

The built app is in `src-tauri/target/release/bundle/macos/`. Copy it to `/Applications` to use it.

Add a PDF with "PDF を追加…" in the library, by dropping it on the window, or with "Open With" in Finder.

### Shortcuts

| Key | Action |
|-----|--------|
| Cmd+F / Cmd+G | Search / next result |
| Cmd+D | Bookmark the page |
| Cmd+\ | Left pane (library, pages, contents, search, notes) |
| Cmd+T | Translation column |
| Cmd+J | AI column |
| Cmd+[ / Cmd+] | Back / forward after a jump |
| Cmd++ / Cmd+- / Cmd+0 | Zoom in / out / 100% |
| Cmd+Z / Cmd+Shift+Z | Undo / redo an annotation |
| C | Frame a part of the page for an outside AI |

## Tech Stack

- **App**: [Tauri v2](https://tauri.app/) (Rust + WebView)
- **Frontend**: React 19 + TypeScript + Tailwind CSS v4 + shadcn/ui
- **PDF**: [PDF.js](https://mozilla.github.io/pdf.js/) 6, bundled locally
- **DB**: SQLite via rusqlite (all SQL on the Rust side)
- **AI**: a local Ollama

## Development

```bash
npm run build                               # Type check + frontend build
npm run test:e2e                            # End-to-end tests in WebKit
cd src-tauri && cargo test                  # Rust tests
cd src-tauri && cargo clippy --all-targets
```

First time for the end-to-end tests: `npx playwright install webkit`.

Architecture and rules are in [CLAUDE.md](CLAUDE.md), the direction in [SPEC.md](SPEC.md).

## Icon

An open book with "A" on one page and "あ" on the other. The source is [`src-tauri/icons/icon.svg`](src-tauri/icons/icon.svg). The letters are outlines of Noto Sans JP (SIL Open Font License 1.1).

## License

[MIT](LICENSE)
