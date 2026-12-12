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

/// Page count and author are only known after the PDF is parsed in the viewer.
pub fn update_metadata(
    conn: &Connection,
    id: i64,
    author: Option<&str>,
    page_count: i64,
) -> AppResult<Document> {
    let changed = conn.execute(
        "UPDATE documents
         SET author = ?2, page_count = ?3, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?1",
        params![id, author, page_count],
    )?;
    if changed == 0 {
        return Err(AppError::DocumentNotFound(id));
    }
    get(conn, id)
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

        let updated = update_metadata(&conn, doc.id, Some("Ada"), 120).unwrap();

        assert_eq!(updated.author.as_deref(), Some("Ada"));
        assert_eq!(updated.page_count, 120);
    }

    #[test]
    fn unknown_id_is_reported() {
        let conn = test_connection();

        assert!(matches!(
            get(&conn, 42),
            Err(AppError::DocumentNotFound(42))
        ));
        assert!(matches!(
            update_metadata(&conn, 42, None, 1),
            Err(AppError::DocumentNotFound(42))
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
