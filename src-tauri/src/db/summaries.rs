use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};

use crate::db::documents;
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub first_page: i64,
    pub last_page: i64,
    pub title: String,
    pub model: String,
    pub text: String,
    #[serde(default)]
    pub created_at: String,
}

fn from_row(row: &Row<'_>) -> rusqlite::Result<Summary> {
    Ok(Summary {
        first_page: row.get(0)?,
        last_page: row.get(1)?,
        title: row.get(2)?,
        model: row.get(3)?,
        text: row.get(4)?,
        created_at: row.get(5)?,
    })
}

/// `None` when this range of pages has not been summarized yet.
pub fn get(
    conn: &Connection,
    document_id: i64,
    first_page: i64,
    last_page: i64,
) -> AppResult<Option<Summary>> {
    Ok(conn
        .query_row(
            "SELECT first_page, last_page, title, model, text, created_at FROM summaries
             WHERE document_id = ?1 AND first_page = ?2 AND last_page = ?3",
            params![document_id, first_page, last_page],
            from_row,
        )
        .optional()?)
}

/// All saved summaries of a document, in page order.
pub fn list(conn: &Connection, document_id: i64) -> AppResult<Vec<Summary>> {
    let mut stmt = conn.prepare(
        "SELECT first_page, last_page, title, model, text, created_at FROM summaries
         WHERE document_id = ?1 ORDER BY first_page, last_page",
    )?;
    let summaries = stmt
        .query_map([document_id], from_row)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(summaries)
}

/// Saves a summary, replacing an earlier one of the same pages.
pub fn save(conn: &Connection, document_id: i64, summary: &Summary) -> AppResult<Summary> {
    documents::get(conn, document_id)?;
    conn.execute(
        "INSERT INTO summaries (document_id, first_page, last_page, title, model, text)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT (document_id, first_page, last_page) DO UPDATE SET
             title = excluded.title,
             model = excluded.model,
             text = excluded.text,
             created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')",
        params![
            document_id,
            summary.first_page,
            summary.last_page,
            summary.title,
            summary.model,
            summary.text
        ],
    )?;
    get(conn, document_id, summary.first_page, summary.last_page)?
        .ok_or(AppError::DocumentNotFound(document_id))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_connection;

    fn summary(text: &str) -> Summary {
        Summary {
            first_page: 34,
            last_page: 41,
            title: "Chapter 2".into(),
            model: "m".into(),
            text: text.into(),
            created_at: String::new(),
        }
    }

    #[test]
    fn save_get_and_replace() {
        let conn = test_connection();
        let doc = documents::insert_or_get(&conn, "/books/a.pdf", "a").unwrap();
        assert!(get(&conn, doc.id, 34, 41).unwrap().is_none());

        save(&conn, doc.id, &summary("first")).unwrap();
        save(&conn, doc.id, &summary("second")).unwrap();

        assert_eq!(get(&conn, doc.id, 34, 41).unwrap().unwrap().text, "second");
        assert!(get(&conn, doc.id, 34, 40).unwrap().is_none());
        assert_eq!(list(&conn, doc.id).unwrap().len(), 1);
    }

    #[test]
    fn removing_the_document_removes_its_summaries() {
        let conn = test_connection();
        let doc = documents::insert_or_get(&conn, "/books/a.pdf", "a").unwrap();
        save(&conn, doc.id, &summary("x")).unwrap();

        documents::remove(&conn, doc.id).unwrap();

        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM summaries", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 0);
    }
}
