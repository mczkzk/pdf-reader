# CLAUDE.md

Local-first PDF reader for macOS. Requirements and phases: [SPEC.md](SPEC.md) (a direction, not a fixed contract).

## This repository will become public

Never commit anything that should not be public: work or employer info, real names, email addresses
other than the GitHub noreply one, secrets, API keys, absolute local paths, or PDF files (test PDFs are
often copyrighted; `*.pdf` is ignored). Generate test PDFs on the fly instead.

## Commands

```sh
npm run tauri dev                 # run the app
npm run build                     # type check + frontend build
cd src-tauri && cargo test        # Rust tests (migrations, repositories, commands)
cd src-tauri && cargo clippy --all-targets
cd src-tauri && cargo fmt
```

Dev database: `~/Library/Application Support/io.github.mczkzk.local-pdf-reader/library.db`.
The `sqlite3` CLI does not enable foreign keys by default, so `ON DELETE CASCADE` does not fire there.

## Architecture

- **UI never touches SQL.** React calls typed wrappers in `src/lib/api/*.ts`, which `invoke` Rust
  commands in `src-tauri/src/commands.rs`. SQL lives in `src-tauri/src/db/<table>.rs`.
  Keep the TypeScript types in `src/lib/api/` in sync with the Rust structs they mirror.
- **SQLite via `rusqlite`** (bundled), one connection behind a `Mutex`, WAL mode, foreign keys on.
- **Migrations**: `src-tauri/migrations/000N_*.sql`, listed in order in `src-tauri/src/db/migrations.rs`.
  The schema version is SQLite `user_version`. Never edit a shipped migration; add a new one.
  Each migration runs in a transaction; an existing database is copied before migrating;
  a database from a newer app version is refused.
- **PDF files are referenced, not copied.** `read_document_file` only serves files registered in the
  library, so the UI cannot read arbitrary files. Bytes go over IPC as a raw `ipc::Response`.
- **PDF.js 6** (`pdfjs-dist`), worker bundled locally (`src/lib/pdf/pdfjs.ts`). Pages render to a
  canvas at `devicePixelRatio`. Annotations must go in a separate layer, never into the PDF canvas.
- Title defaults to the file name; author and page count are filled in on first open
  (`page_count = 0` means "not parsed yet").
- Frontend layout: `src/features/<feature>/` for feature components and hooks,
  `src/components/ui/` for shadcn/ui components.
- No network access at runtime: no remote fonts, CDNs, telemetry.

## Status

Phase 1 (basic viewer). Remaining:

- [ ] Page navigation (prev/next, go to page), single page and continuous scroll
- [ ] Zoom (in/out, fit width, fit page)
- [ ] Table of contents (`pdf.getOutline()`) in the left pane
- [ ] Save and restore reading position (page, scroll within page, zoom, mode, progress, last read). Reopen-on-launch already reads `last_read_at`, but nothing writes it yet
- [ ] Remove from library, relink a missing file
