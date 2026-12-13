-- Phase 2: annotations (highlights, pen strokes, sticky notes), kept apart from the PDF file.
-- Positions are in PDF points with the origin at the top left of the page as shown (scale 1),
-- so they stay in place at any zoom.

CREATE TABLE annotations (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    document_id INTEGER NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
    page_number INTEGER NOT NULL CHECK (page_number >= 1),
    kind        TEXT    NOT NULL CHECK (kind IN ('highlight', 'ink', 'note')),
    color       TEXT    NOT NULL,
    -- The shape, as JSON: highlight {"rects": [...]}, ink {"width": n, "points": [[x, y], ...]},
    -- note {"x": n, "y": n}.
    data        TEXT    NOT NULL CHECK (json_valid(data)),
    -- The highlighted words, or the note's body. NULL for pen strokes.
    text        TEXT,
    created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_annotations_document_page ON annotations (document_id, page_number);
