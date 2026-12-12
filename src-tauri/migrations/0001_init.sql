-- Phase 1: library and reading position.
-- Times are stored as UTC ISO 8601 text so the data stays readable outside this app.

CREATE TABLE documents (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    file_path   TEXT    NOT NULL UNIQUE,
    title       TEXT    NOT NULL,
    author      TEXT,
    page_count  INTEGER NOT NULL CHECK (page_count >= 0),
    created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE reading_progress (
    document_id     INTEGER PRIMARY KEY REFERENCES documents (id) ON DELETE CASCADE,
    current_page    INTEGER NOT NULL DEFAULT 1 CHECK (current_page >= 1),
    -- Position inside the current page, from 0 (top) to 1 (bottom),
    -- so it survives zoom and window size changes.
    scroll_position REAL    NOT NULL DEFAULT 0 CHECK (scroll_position BETWEEN 0 AND 1),
    zoom_level      REAL    NOT NULL DEFAULT 1 CHECK (zoom_level > 0),
    display_mode    TEXT    NOT NULL DEFAULT 'continuous' CHECK (display_mode IN ('single', 'continuous')),
    progress        REAL    NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 1),
    last_read_at    TEXT
);

CREATE INDEX idx_reading_progress_last_read_at ON reading_progress (last_read_at);
