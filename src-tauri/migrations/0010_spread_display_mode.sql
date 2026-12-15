-- A third way to lay pages out: two side by side, like an open book ('spread').
-- SQLite cannot change a CHECK on an existing column, so the table is built again with the
-- wider rule and the saved positions are carried over.
CREATE TABLE reading_progress_new (
    document_id     INTEGER PRIMARY KEY REFERENCES documents (id) ON DELETE CASCADE,
    current_page    INTEGER NOT NULL DEFAULT 1 CHECK (current_page >= 1),
    scroll_position REAL    NOT NULL DEFAULT 0 CHECK (scroll_position BETWEEN 0 AND 1),
    zoom_level      REAL    NOT NULL DEFAULT 1 CHECK (zoom_level > 0),
    display_mode    TEXT    NOT NULL DEFAULT 'continuous' CHECK (display_mode IN ('single', 'continuous', 'spread')),
    progress        REAL    NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 1),
    last_read_at    TEXT,
    zoom_fit        TEXT CHECK (zoom_fit IN ('width', 'page'))
);

INSERT INTO reading_progress_new
    (document_id, current_page, scroll_position, zoom_level, display_mode, progress, last_read_at, zoom_fit)
SELECT document_id, current_page, scroll_position, zoom_level, display_mode, progress, last_read_at, zoom_fit
FROM reading_progress;

DROP TABLE reading_progress;
ALTER TABLE reading_progress_new RENAME TO reading_progress;

CREATE INDEX idx_reading_progress_last_read_at ON reading_progress (last_read_at);
