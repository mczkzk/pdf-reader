use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;

use crate::db::documents;
use crate::error::AppResult;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PageTranslation {
    pub page_number: i64,
    pub model: String,
    pub data: serde_json::Value,
    pub created_at: String,
}

/// `None` when the page has not been translated yet.
pub fn get(
    conn: &Connection,
    document_id: i64,
    page_number: i64,
) -> AppResult<Option<PageTranslation>> {
    let row = conn
        .query_row(
            "SELECT page_number, model, data, created_at FROM page_translations
             WHERE document_id = ?1 AND page_number = ?2",
            params![document_id, page_number],
            |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                ))
            },
        )
        .optional()?;
    let Some((page_number, model, data, created_at)) = row else {
        return Ok(None);
    };
    Ok(Some(PageTranslation {
        page_number,
        model,
        data: serde_json::from_str(&data).map_err(|e| {
            rusqlite::Error::FromSqlConversionFailure(2, rusqlite::types::Type::Text, e.into())
        })?,
        created_at,
    }))
}

/// The pages that have a saved translation, in page order.
pub fn list_pages(conn: &Connection, document_id: i64) -> AppResult<Vec<i64>> {
    let mut stmt = conn.prepare(
        "SELECT page_number FROM page_translations WHERE document_id = ?1 ORDER BY page_number",
    )?;
    let pages = stmt
        .query_map([document_id], |row| row.get(0))?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(pages)
}

/// Saves a page's translation, replacing an earlier one.
pub fn save(
    conn: &Connection,
    document_id: i64,
    page_number: i64,
    model: &str,
    data: &serde_json::Value,
) -> AppResult<PageTranslation> {
    documents::get(conn, document_id)?;
    conn.execute(
        "INSERT INTO page_translations (document_id, page_number, model, data) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT (document_id, page_number) DO UPDATE SET
             model = excluded.model,
             data = excluded.data,
             created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')",
        params![document_id, page_number, model, data.to_string()],
    )?;
    get(conn, document_id, page_number)?
        .ok_or(crate::error::AppError::DocumentNotFound(document_id))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_connection;
    use serde_json::json;

    #[test]
    fn save_get_and_replace() {
        let conn = test_connection();
        let doc = documents::insert_or_get(&conn, "/books/a.pdf", "a").unwrap();
        assert!(get(&conn, doc.id, 3).unwrap().is_none());

        save(&conn, doc.id, 3, "model-a", &json!({ "paragraphs": [] })).unwrap();
        let replaced = save(&conn, doc.id, 3, "model-b", &json!({ "paragraphs": [1] })).unwrap();

        assert_eq!(replaced.model, "model-b");
        assert_eq!(
            get(&conn, doc.id, 3).unwrap().unwrap().data,
            json!({ "paragraphs": [1] })
        );
    }

    #[test]
    fn list_pages_in_order() {
        let conn = test_connection();
        let doc = documents::insert_or_get(&conn, "/books/a.pdf", "a").unwrap();
        save(&conn, doc.id, 9, "m", &json!({})).unwrap();
        save(&conn, doc.id, 2, "m", &json!({})).unwrap();

        assert_eq!(list_pages(&conn, doc.id).unwrap(), [2, 9]);
    }

    #[test]
    fn removing_the_document_removes_its_translations() {
        let conn = test_connection();
        let doc = documents::insert_or_get(&conn, "/books/a.pdf", "a").unwrap();
        save(&conn, doc.id, 1, "m", &json!({})).unwrap();

        documents::remove(&conn, doc.id).unwrap();

        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM page_translations", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(count, 0);
    }
}
