use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::Serialize;

use crate::error::{AppError, AppResult};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Document {
    pub id: i64,
    pub file_path: String,
    pub title: String,
    pub author: Option<String>,
    pub page_count: i64,
    pub created_at: String,
    pub updated_at: String,
    pub last_read_at: Option<String>,
}

const SELECT_DOCUMENT: &str = "
    SELECT d.id, d.file_path, d.title, d.author, d.page_count, d.created_at, d.updated_at, p.last_read_at
    FROM documents d
    LEFT JOIN reading_progress p ON p.document_id = d.id";

fn from_row(row: &Row<'_>) -> rusqlite::Result<Document> {
    Ok(Document {
        id: row.get(0)?,
        file_path: row.get(1)?,
        title: row.get(2)?,
        author: row.get(3)?,
        page_count: row.get(4)?,
        created_at: row.get(5)?,
        updated_at: row.get(6)?,
        last_read_at: row.get(7)?,
    })
}

/// Most recently read first, then newest added, so the book in progress stays on top.
pub fn list(conn: &Connection) -> AppResult<Vec<Document>> {
    let mut stmt = conn.prepare(&format!(
        "{SELECT_DOCUMENT} ORDER BY p.last_read_at IS NULL, p.last_read_at DESC, d.created_at DESC, d.id DESC"
    ))?;
    let documents = stmt
        .query_map([], from_row)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(documents)
}

pub fn get(conn: &Connection, id: i64) -> AppResult<Document> {
    conn.query_row(
        &format!("{SELECT_DOCUMENT} WHERE d.id = ?1"),
        [id],
        from_row,
    )
    .optional()?
    .ok_or(AppError::DocumentNotFound(id))
}

/// Adding the same file twice returns the existing entry, so its notes stay attached to it.
pub fn insert_or_get(conn: &Connection, file_path: &str, title: &str) -> AppResult<Document> {
    conn.execute(
        "INSERT INTO documents (file_path, title, page_count) VALUES (?1, ?2, 0)
         ON CONFLICT (file_path) DO NOTHING",
        params![file_path, title],
    )?;
    let id: i64 = conn.query_row(
        "SELECT id FROM documents WHERE file_path = ?1",
        [file_path],
        |row| row.get(0),
    )?;
    get(conn, id)
}

/// Page count and author are only known after the PDF is parsed in the viewer. So is the title
/// the PDF gives itself: with `title`, it replaces the one made from the file name.
pub fn update_metadata(
    conn: &Connection,
    id: i64,
    title: Option<&str>,
    author: Option<&str>,
    page_count: i64,
) -> AppResult<Document> {
    let changed = conn.execute(
        "UPDATE documents
         SET title = COALESCE(?2, title), author = ?3, page_count = ?4,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?1",
        params![id, title, author, page_count],
    )?;
    if changed == 0 {
        return Err(AppError::DocumentNotFound(id));
    }
    get(conn, id)
}

/// Points an entry at a file that was moved or renamed. Title and reading position are kept.
/// The page count is cleared so the viewer reads it again, in case the file is a different edition.
pub fn relink(conn: &Connection, id: i64, file_path: &str) -> AppResult<Document> {
    ensure_not_another_book(conn, id, file_path)?;

    let changed = conn.execute(
        "UPDATE documents
         SET file_path = ?2, page_count = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?1",
        params![id, file_path],
    )?;
    if changed == 0 {
        return Err(AppError::DocumentNotFound(id));
    }
    // The picture of the first page was drawn from the old file.
    conn.execute("DELETE FROM covers WHERE document_id = ?1", [id])?;
    get(conn, id)
}

/// Refuses a file that another entry of the library already points at: two entries for one file
/// would each keep their own notes about it.
pub fn ensure_not_another_book(conn: &Connection, id: i64, file_path: &str) -> AppResult<()> {
    let taken_by: Option<i64> = conn
        .query_row(
            "SELECT id FROM documents WHERE file_path = ?1",
            [file_path],
            |row| row.get(0),
        )
        .optional()?;
    match taken_by {
        Some(other) if other != id => Err(AppError::AlreadyInLibrary(file_path.to_owned())),
        _ => Ok(()),
    }
}

/// The fingerprint of the file's bytes, if the file has been read since fingerprints were kept.
pub fn content_hash(conn: &Connection, id: i64) -> AppResult<Option<String>> {
    conn.query_row(
        "SELECT content_hash FROM documents WHERE id = ?1",
        [id],
        |row| row.get(0),
    )
    .optional()?
    .ok_or(AppError::DocumentNotFound(id))
}

pub fn set_content_hash(conn: &Connection, id: i64, hash: &str) -> AppResult<()> {
    conn.execute(
        "UPDATE documents SET content_hash = ?2 WHERE id = ?1",
        params![id, hash],
    )?;
    Ok(())
}

/// Removes the entry and everything saved about it (reading position, annotations, bookmarks,
/// translations, summaries).
/// The PDF file itself is not touched.
pub fn remove(conn: &Connection, id: i64) -> AppResult<()> {
    let changed = conn.execute("DELETE FROM documents WHERE id = ?1", [id])?;
    if changed == 0 {
        return Err(AppError::DocumentNotFound(id));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_connection;

    #[test]
    fn adding_same_path_twice_keeps_one_entry() {
        let conn = test_connection();

        let first = insert_or_get(&conn, "/books/a.pdf", "a").unwrap();
        let second = insert_or_get(&conn, "/books/a.pdf", "renamed").unwrap();

        assert_eq!(first.id, second.id);
        assert_eq!(second.title, "a");
        assert_eq!(list(&conn).unwrap().len(), 1);
    }

    #[test]
    fn update_metadata_saves_author_and_page_count() {
        let conn = test_connection();
        let doc = insert_or_get(&conn, "/books/a.pdf", "a").unwrap();

        let updated = update_metadata(&conn, doc.id, None, Some("Ada"), 120).unwrap();

        assert_eq!(updated.author.as_deref(), Some("Ada"));
        assert_eq!(updated.page_count, 120);
        // Without a title of its own, the book keeps the one it has.
        assert_eq!(updated.title, "a");

        let titled = update_metadata(&conn, doc.id, Some("A Book"), None, 120).unwrap();
        assert_eq!(titled.title, "A Book");
    }

    #[test]
    fn unknown_id_is_reported() {
        let conn = test_connection();

        assert!(matches!(
            get(&conn, 42),
            Err(AppError::DocumentNotFound(42))
        ));
        assert!(matches!(
            update_metadata(&conn, 42, None, None, 1),
            Err(AppError::DocumentNotFound(42))
        ));
    }

    #[test]
    fn the_fingerprint_is_empty_until_set() {
        let conn = test_connection();
        let doc = insert_or_get(&conn, "/books/a.pdf", "a").unwrap();

        assert_eq!(content_hash(&conn, doc.id).unwrap(), None);
        set_content_hash(&conn, doc.id, "abc").unwrap();
        assert_eq!(content_hash(&conn, doc.id).unwrap().as_deref(), Some("abc"));
        assert!(matches!(
            content_hash(&conn, 42),
            Err(AppError::DocumentNotFound(42))
        ));
    }

    #[test]
    fn relink_changes_path_and_keeps_title() {
        let conn = test_connection();
        let doc = insert_or_get(&conn, "/books/a.pdf", "a").unwrap();
        update_metadata(&conn, doc.id, None, None, 120).unwrap();

        let moved = relink(&conn, doc.id, "/moved/a-renamed.pdf").unwrap();

        assert_eq!(moved.id, doc.id);
        assert_eq!(moved.file_path, "/moved/a-renamed.pdf");
        assert_eq!(moved.title, "a");
        assert_eq!(moved.page_count, 0);
    }

    #[test]
    fn relink_to_own_path_is_allowed() {
        let conn = test_connection();
        let doc = insert_or_get(&conn, "/books/a.pdf", "a").unwrap();

        assert!(relink(&conn, doc.id, "/books/a.pdf").is_ok());
    }

    #[test]
    fn relink_to_a_path_another_entry_uses_is_refused() {
        let conn = test_connection();
        let a = insert_or_get(&conn, "/books/a.pdf", "a").unwrap();
        insert_or_get(&conn, "/books/b.pdf", "b").unwrap();

        assert!(matches!(
            relink(&conn, a.id, "/books/b.pdf"),
            Err(AppError::AlreadyInLibrary(_))
        ));
    }

    #[test]
    fn remove_deletes_entry_and_its_reading_position() {
        let conn = test_connection();
        let doc = insert_or_get(&conn, "/books/a.pdf", "a").unwrap();
        conn.execute(
            "INSERT INTO reading_progress (document_id, current_page) VALUES (?1, 5)",
            [doc.id],
        )
        .unwrap();

        remove(&conn, doc.id).unwrap();

        assert!(list(&conn).unwrap().is_empty());
        let progress_rows: i64 = conn
            .query_row("SELECT COUNT(*) FROM reading_progress", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(progress_rows, 0);
        assert!(matches!(
            remove(&conn, doc.id),
            Err(AppError::DocumentNotFound(_))
        ));
    }

    #[test]
    fn recently_read_comes_first() {
        let conn = test_connection();
        let older = insert_or_get(&conn, "/books/old.pdf", "old").unwrap();
        let _newer = insert_or_get(&conn, "/books/new.pdf", "new").unwrap();
        conn.execute(
            "INSERT INTO reading_progress (document_id, last_read_at) VALUES (?1, '2026-01-01T00:00:00.000Z')",
            [older.id],
        )
        .unwrap();

        let titles: Vec<_> = list(&conn).unwrap().into_iter().map(|d| d.title).collect();

        assert_eq!(titles, ["old", "new"]);
    }
}
