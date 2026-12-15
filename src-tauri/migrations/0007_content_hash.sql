-- A fingerprint of the PDF's bytes, so pointing a book at a different file by mistake can be
-- noticed. NULL until the file is read for the first time after this change.
ALTER TABLE documents ADD COLUMN content_hash TEXT;
