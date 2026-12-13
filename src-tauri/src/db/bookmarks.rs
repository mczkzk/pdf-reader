use rusqlite::{Connection, Row, params};
use serde::Serialize;

use crate::db::documents;
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Bookmark {
    pub id: i64,
    pub document_id: i64,
    pub page_number: i64,
    pub created_at: String,
}

const SELECT: &str = "SELECT id, document_id, page_number, created_at FROM bookmarks";

fn from_row(row: &Row<'_>) -> rusqlite::Result<Bookmark> {
    Ok(Bookmark {
        id: row.get(0)?,
        document_id: row.get(1)?,
        page_number: row.get(2)?,
        created_at: row.get(3)?,
    })
}

/// In page order.
pub fn list(conn: &Connection, document_id: i64) -> AppResult<Vec<Bookmark>> {
    let mut stmt = conn.prepare(&format!(
        "{SELECT} WHERE document_id = ?1 ORDER BY page_number"
    ))?;
    let bookmarks = stmt
        .query_map([document_id], from_row)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(bookmarks)
}

/// Bookmarking a page twice returns the existing bookmark.
pub fn add(conn: &Connection, document_id: i64, page_number: i64) -> AppResult<Bookmark> {
    documents::get(conn, document_id)?;
    conn.execute(
        "INSERT INTO bookmarks (document_id, page_number) VALUES (?1, ?2)
         ON CONFLICT (document_id, page_number) DO NOTHING",
        params![document_id, page_number],
    )?;
    Ok(conn.query_row(
        &format!("{SELECT} WHERE document_id = ?1 AND page_number = ?2"),
        params![document_id, page_number],
        from_row,
    )?)
}

pub fn remove(conn: &Connection, id: i64) -> AppResult<()> {
    let changed = conn.execute("DELETE FROM bookmarks WHERE id = ?1", [id])?;
    if changed == 0 {
        return Err(AppError::BookmarkNotFound(id));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_connection;

    #[test]
    fn add_list_and_remove() {
        let conn = test_connection();
        let doc = documents::insert_or_get(&conn, "/books/a.pdf", "a").unwrap();

        let later = add(&conn, doc.id, 30).unwrap();
        add(&conn, doc.id, 4).unwrap();
        let pages: Vec<_> = list(&conn, doc.id)
            .unwrap()
            .iter()
            .map(|b| b.page_number)
            .collect();
        assert_eq!(pages, [4, 30]);

        remove(&conn, later.id).unwrap();
        assert_eq!(list(&conn, doc.id).unwrap().len(), 1);
        assert!(matches!(
            remove(&conn, later.id),
            Err(AppError::BookmarkNotFound(_))
        ));
    }

    #[test]
    fn same_page_twice_keeps_one_bookmark() {
        let conn = test_connection();
        let doc = documents::insert_or_get(&conn, "/books/a.pdf", "a").unwrap();

        let first = add(&conn, doc.id, 7).unwrap();
        let second = add(&conn, doc.id, 7).unwrap();

        assert_eq!(first, second);
        assert_eq!(list(&conn, doc.id).unwrap().len(), 1);
    }

    #[test]
    fn removing_the_document_removes_its_bookmarks() {
        let conn = test_connection();
        let doc = documents::insert_or_get(&conn, "/books/a.pdf", "a").unwrap();
        add(&conn, doc.id, 1).unwrap();

        documents::remove(&conn, doc.id).unwrap();

        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM bookmarks", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 0);
    }
}
