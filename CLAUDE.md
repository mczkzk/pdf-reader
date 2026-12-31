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
npm run test:e2e                  # frontend end-to-end tests in WebKit (see "Testing")
cd src-tauri && cargo test        # Rust tests (migrations, repositories, commands)
cd src-tauri && cargo clippy --all-targets
cd src-tauri && cargo fmt
```

**Version**: raise it before every `npm run tauri build`, in all three places at once
(`package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, the last being what the
About window shows), as its own commit. Before 1.0: a new feature raises the middle number
(0.2.0 → 0.3.0), only fixes or dependency updates raise the last one (0.2.0 → 0.2.1).

Dev database: `~/Library/Application Support/io.github.mczkzk.pdf-reader/library.db`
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
- A fingerprint of each PDF's bytes (`documents.content_hash`, SHA-256) is kept, so pointing a
  book at a different file is noticed and asked about (`compare_document_file`).
- **PDF files are referenced, not copied.** `read_document_file` only serves files registered in the
  library, so the UI cannot read arbitrary files. Bytes go over IPC as a raw `ipc::Response`.
- **PDF.js 6** (`pdfjs-dist`), worker bundled locally (`src/lib/pdf/pdfjs.ts`), and so are the
  files it loads by name (character tables for Japanese fonts, stand-in fonts, picture decoders:
  `pdfjsAssets.vite.ts`). Without the tables Japanese text is silently left out of the page. Pages render to a
  canvas at `devicePixelRatio`, with PDF.js's text layer on top for selection.
  Annotations must go in a separate layer, never into the PDF canvas.
- Annotations are stored in page points at scale 1 (origin top left), never in screen pixels.
  Their `data` JSON format is defined only by the TypeScript types in `src/lib/api/annotations.ts`.
  Undo of a delete restores the same id (`restore_annotation`), so the undo history stays valid.
- Title defaults to the file name; on first open the PDF's own title replaces it if it has a
  usable one, and author and page count are filled in (`page_count = 0` means "not parsed yet").
  The library shows the file name under the title whenever they differ.
- Frontend layout: `src/features/<feature>/` for feature components and hooks,
  `src/components/ui/` for shadcn/ui components.
- **One way to move in the book**: `reveal` in `PdfViewer.tsx` (also behind `goToPage` and
  `goToPosition`). Pages never scroll by themselves; they ask the viewer (`onReveal`). Scroll
  positions are computed from the layout (`src/features/viewer/layout.ts`), not measured, and the
  "current page" is the one crossing `READING_LINE`.
- In continuous scroll only the pages near the screen exist (`pageWindowAt`). Components that are
  costly to draw are wrapped in `memo`, so props passed to them must keep their identity
  (`useMemo`/`useCallback`) unless they really changed.
- Errors shown to the reader go through `readerMessage` (`src/lib/errors.ts`); Rust error texts
  (`error.rs`) are Japanese because they are shown as they are.
- No network access at runtime: no remote fonts, CDNs, telemetry. The app itself only talks to a
  local Ollama at `http://127.0.0.1:11434` (`src/lib/ai/ollama.ts`). Models that a signed-in
  Ollama would run on a server elsewhere are never offered (`listModels`). Book content leaves the
  machine only when the reader presses a button in "外部の AI に聞く" (`src/features/ask/`): the app
  then opens Claude, ChatGPT or Gemini with the question, and copies a picture for the reader to
  paste. No API keys, no requests of its own.
- **Kindle for Mac** (`src-tauri/src/kindle/`, `src/features/kindle/`) is a way in of its own, in
  a second window (label `kindle`), and shares only the sentence splitting and the AI with the PDF
  side. The window is picked in macOS's own chooser and watched as a stream, which needs no Screen
  Recording permission; never ask for that permission, which would open the whole screen to the
  app. Only a window of Kindle is taken. Pictures and the English are never saved; translations
  and notes (which quote a few words) are, by a fingerprint of their paragraph, in `kindle-translations.db` beside the library, because
  the library is backed up into a folder of the reader's choice. If Kindle ever hides its pages
  from capture, that is not to be worked around.
- **The Mac's own translation** (`src-tauri/src/mac_translation.rs`, Apple's Translation framework,
  macOS 26 or later) translates PDF and Kindle pages (`src/lib/ai/fastTranslate.ts`), about four
  times as fast as qwen3:8b and about as well. It can only be called from Swift, so `build.rs` compiles
  `swift/translation.swift` in. It answers only while the main thread handles events, so its test
  has a `main` of its own (`tests/mac_translation.rs`). Both it and the AI now and then get large
  numbers wrong ("100 million" as 1000万), so every sentence is checked (`src/lib/ai/numbers.ts`),
  translated again another way, and marked if the number is still wrong. The languages are never
  downloaded by the app; without them the AI translates. Without Ollama, translating goes on and
  only notes and summaries wait.
- Two kinds of AI, on purpose: the local one for work that runs unattended and free (notes on hard
  English, chapter summaries, translation where the Mac cannot), outside services for studying a passage in depth (fast, read pictures, build
  interactive demos). How each service takes a question differs and is not all official; see the
  comments in `src/features/ask/services.ts` before changing it.

## Testing

- `npm run test:e2e` runs Playwright in WebKit (the engine the macOS app uses) against
  `tests/e2e/harness`: the real frontend, with the Rust commands (`tauriMock.ts`), the system
  dialogs and Ollama (`tests/e2e/fakeOllama.mjs`, on its own port) replaced by stand-ins.
  First time: `npx playwright install webkit`.
- A new Rust command is added to the table in `src/lib/api/commands.ts`; the wrappers and the test
  stand-in (`tests/e2e/harness/tauriMock.ts`) are typed by it, so a missing case is a type error
  (`npm run test:e2e` type-checks the tests first). The stand-in must follow the Rust rules: what is
  refused, what is deleted together, the order of lists.
- Add a test for every UI bug that gets fixed. The harness cannot cover the native side (menus,
  real dialogs, real files), which still needs a manual check in `npm run tauri dev`.
- Tests pause the background preparation unless they are about it (`openBook(..., { background:
  true })`). The fake AI answers at once, so the worker redraws the app dozens of times a second,
  and text put into a just-mounted input in one go (Playwright `fill`, also a paste) was lost in
  9 of 100 runs: React never got the change. 0 of 100 with real key presses, after 300 ms, or
  with the worker paused. Not a concern with a real AI (seconds per job), but it is why two tests
  used to fail now and then.

## UI rules

- Up to four columns side by side: left pane | page | translation | AI. Each opens and closes on
  its own and remembers its state and width.
- A closed column stays in sight as a narrow strip at the edge it opens from (the left pane as
  its tabs' icons) and slides open on a click. The toolbar only holds what acts on the page, and
  no control is duplicated.
- The left pane is for getting around the book; the columns right of the page help read it.
- All text shown to the reader is Japanese. Instructions sent to the AI stay in English.

## Status

Phase 1 (basic viewer) is complete and the app is usable day to day. Order changed from SPEC.md:
viewer basics first, then annotations (sticky notes and pen are a must), then the rest.

- [x] Text selection and copy (PDF.js text layer, `src/lib/pdf/textLayer.css`)
- [x] Search in the PDF (Cmd+F, Cmd+G, result list, highlights via the CSS Custom Highlight API)
- [x] Page thumbnails (sidebar "Pages" tab)
- [x] Links inside the PDF (own link layer from `page.getAnnotations()`; web links only http(s), mailto, tel)
- [x] Annotations: highlight, pen, sticky notes, eraser, undo/redo (`annotations` table, migration 0003)
- [x] Click a mark to change its color, comment on highlights, list of all annotations ("Notes" tab)
- [x] Back up and restore the library (Library tab footer). Restore works on a copy, upgrades older
      backups, and keeps the previous library as `library.before-restore-<time>.bak.db`
- [x] Automatic backup into a folder chosen once (Library tab footer; the folder is kept in
      `settings.json` beside the database, `src-tauri/src/settings.rs`: the web view's storage is
      per address, so the built app and `tauri dev` each have their own, and it only holds what
      may be lost, like column widths): at start and every half hour, only if something changed, one file per
      day, the newest 7 kept (`Database::auto_backup`)
- [x] Covers in the library: each book's first page as a small JPEG (`covers` table, migration
      0008), drawn once when the book is opened, or in the background for books not opened yet
- [x] Bookmarks (toolbar button and Cmd+D, listed in the Notes tab, marked on thumbnails)
- [x] Library order updates as soon as a book is read
- [x] Four-column layout (see "UI rules"): Cmd+\ left pane, Cmd+T translation, Cmd+J AI
- [x] AI column, through a local Ollama, answers in Japanese: quick questions about selected words
      or the page. The summary of the chapter being read (saved in `summaries`, written in the
      background) is shown at the top of the table of contents, not in the AI column
- [x] Translation pane (Cmd+T, separate from the AI chat): the page on screen, sentence by sentence;
      pointing at a sentence on either side marks the other. Saved per page (`page_translations`),
      next page translated ahead. Each book has a language (`documents.language`,
      migration 0009), guessed on first open from a sample of pages (`isJapaneseBook`: a page of
      code alone looks English) and shown and changed in the translation column's menu, which holds everything that decides
      what is translated, for the page and for the book (nothing about it in the library). A
      Japanese book is not translated; in a book the app took for English, a Japanese page is
      left out (`isJapanese`). The reader can overrule either per page in the translation column,
      and what the reader chose is never replaced by a guess (`languageByReader`). Sentences come from `src/lib/pdf/pageSegments.ts`
- [x] Background preparation per book (`src/features/prep/useBookWorker.ts`): one AI job at a time,
      the page on screen first, then every chapter summary, then every page's translation from the
      reader's position on. Pauses for AI chat, can be paused, resumes on the next visit
- [x] Notes on hard English (for a learner around TOEIC 600) per page, written only for pages read
      with the translation open, because they take about three times as long as translating
- [x] Ask an outside AI about selected text or a framed part of a page (capture tool, key C), with
      one request for an explanation (optionally with an interactive visual), opened in the browser, ChatGPT by default. Everything goes as pictures: the
      page on screen, a framed part, or several pages as PNG files copied together
      (`src-tauri/src/page_pictures.rs`). Not yet tried in the real app: pasting several files
- [x] Reading aloud (`src/features/speech/`): the Mac's own voices through the browser's speech
      synthesis, nothing sent anywhere. Sentence by sentence, the one being read marked on the
      page and in the translation; starts at the first sentence in sight, a click on a sentence
      goes on from there, and the next page follows. The toolbar holds one button; the rest floats
      at the top of the pages while reading. Tests replace the voice with a stand-in
- [x] Going back after a jump (`trail` in `PdfViewer.tsx`): a link, the contents, a search result,
      a note or a typed page number leaves the place behind; Cmd+[ and Cmd+] retrace, and buttons
      at the bottom of the pages offer it near where the jump landed. Turning pages, scrolling
      and reading aloud leave nothing (`turnToPage`)
- [x] PDFs given from outside (`src/lib/api/incomingFiles.ts`): dropped on the window, or opened
      with the app from Finder (`RunEvent::Opened`, kept in `OpenedFiles` until the window takes
      them; `fileAssociations` as an alternate viewer, so it never becomes the default by itself).
- [x] The page number printed in the book (`src/lib/pdf/pageLabels.ts`), in a second box in the
      toolbar, only for books where it differs from counting the PDF's pages: shown, and typed to
      go to the page an index or the contents names. Everywhere else the app counts PDF pages.
      The page keeps the width its toolbar needs with that box (`main` in `App.tsx`)
- [x] Two pages side by side like an open book (third page arrangement, `spreadOf` in
      `layout.ts`, migration 0010): the cover alone on the right, then 2-3, 4-5, turned two at a
      time, not scrolled. The translation column shows both pages, the left above the right; the AI
      follows one page, the one last turned to or touched. Not done: two pages side by side
      while scrolling
- [x] Translating the page shown in Kindle for Mac (library tab, "Kindle の画面を翻訳…"), following
      it as pages are turned (`src-tauri/src/kindle/turns.rs`). Paragraphs already translated are
      saved, so a page seen before is shown at once. Every paragraph has its English below it,
      with notes on hard expressions, written one paragraph at a time from the top (a click
      closes both). Work the main
      window does ahead with the AI stops while a Kindle page is translated, because the AI takes
      one request at a time. Translating was tried with the real Kindle 7.72, following and going
      back not yet. A sentence that runs over to the next page is translated whole on both, once
      both were seen since the window was opened (`acrossPages.ts`). Next, if wanted: leaving
      out the words inside figures. Not wanted: asking an outside AI from the Kindle window
- Built on 2026-12-15 and 16 and only tried in the test harness, not yet in the real app with
  a real book. Take an entry out when it has been tried:
  - Marks (marker, search) ran past the ends of lines and sat beside the words in the test
    books. Taken to come from those books' font (Helvetica that is not embedded, the text layer
    16% wider than the drawn line); if a real book shows it too, it is a bug of its own
  - `ai.spec.ts` "a question about a few selected words…" fails now and then: 11 of 50 runs on
    2026-12-31, the same on `main` and on the Kindle branch. The selection then holds more than the
    words dragged over ("Page 1 bottom of 1"). No cause found. Watch selecting text in the app
  - Cmd+[ and Cmd+] on a Japanese keyboard; the buttons at the bottom of the pages
  - The box for the printed page number, on a real book whose numbers differ from the PDF's
  - The open book and its two translations, with real page lengths
  - The fixes of the whole-app look as its reader (column widths, search marks, framing)
- Later. None of these is needed now; they are written down so they are not thought up again.
  Ask before starting one.
  - [ ] Scanned books (pages that are pictures, with no text in them). Search, translation,
        reading aloud and the marker all work on text and do nothing there, and nothing says
        why. At least say so when such a book is opened; reading the text out of the pictures
        (OCR) would be the real fix
  - [ ] Taking notes out of the app: sticky notes, markers and comments as Markdown, or saved
        into a copy of the PDF. They exist only in the app's database now
  - [ ] Dark or sepia pages (the frame of the app follows the system; the page itself stays white)
  - [ ] Turning a page that lies on its side
  - [ ] Search in the reader's own notes (SPEC.md 10.2)
  - [ ] Finding a book in a long library: filter by title, tags or shelves
  - [ ] Printing
  - [ ] PDFs that need a password (not tried; probably fail to open with an error)
  - [ ] Giving the app to others: signing, Apple's notarization, updates
  - [ ] Two pages side by side while scrolling (the open book only turns pages)
  - [ ] Opening a PDF without adding it to the library, which is what would make this app usable
        as the Mac's default for PDFs (invoices and forms would fill the library otherwise)
  - [ ] Full screen (SPEC.md 4.1)
- Not planned: the Markdown context of SPEC.md 12.1 (the page text and the reader's notes copied
  as text for an outside AI). Pages go to an outside AI as pictures now, which carry the text
  as well as figures, and the AI does not need the reader's notes to follow the book.
