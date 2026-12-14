-- AI summaries of a range of pages (a chapter), saved so each is written once.
CREATE TABLE summaries (
    document_id INTEGER NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
    first_page  INTEGER NOT NULL CHECK (first_page >= 1),
    last_page   INTEGER NOT NULL CHECK (last_page >= first_page),
    -- The chapter title as the table of contents gave it when the summary was written.
    title       TEXT    NOT NULL,
    model       TEXT    NOT NULL,
    text        TEXT    NOT NULL,
    created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (document_id, first_page, last_page)
);
