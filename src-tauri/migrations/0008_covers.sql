-- A small picture of each book's first page, shown in the library. Kept here and not drawn
-- each time, because drawing it means reading the whole PDF file.
CREATE TABLE covers (
    document_id INTEGER PRIMARY KEY REFERENCES documents (id) ON DELETE CASCADE,
    -- The picture as a "data:image/jpeg;base64,..." address, ready to show.
    image       TEXT NOT NULL,
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
