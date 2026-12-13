use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};

use crate::db::documents;
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AnnotationKind {
    Highlight,
    Ink,
    Note,
}

impl AnnotationKind {
    fn as_str(self) -> &'static str {
        match self {
            Self::Highlight => "highlight",
            Self::Ink => "ink",
            Self::Note => "note",
        }
    }

    fn parse(value: &str) -> Option<Self> {
        match value {
            "highlight" => Some(Self::Highlight),
            "ink" => Some(Self::Ink),
            "note" => Some(Self::Note),
            _ => None,
        }
    }
}

/// What the viewer sends to create an annotation, or to put a deleted one back.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnnotationInput {
    pub page_number: i64,
    pub kind: AnnotationKind,
    pub color: String,
    /// The shape. Its fields depend on `kind`; the viewer owns that format.
    pub data: serde_json::Value,
    pub text: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Annotation {
    pub id: i64,
    pub document_id: i64,
    #[serde(flatten)]
    pub input: AnnotationInput,
    pub created_at: String,
    pub updated_at: String,
}

const SELECT: &str =
    "SELECT id, document_id, page_number, kind, color, data, text, created_at, updated_at
                      FROM annotations";

fn from_row(row: &Row<'_>) -> rusqlite::Result<Annotation> {
    let kind: String = row.get(3)?;
    let data: String = row.get(5)?;
    let invalid = |column: usize, message: String| {
        rusqlite::Error::FromSqlConversionFailure(
            column,
            rusqlite::types::Type::Text,
            message.into(),
        )
    };
    Ok(Annotation {
        id: row.get(0)?,
        document_id: row.get(1)?,
        input: AnnotationInput {
            page_number: row.get(2)?,
            kind: AnnotationKind::parse(&kind)
                .ok_or_else(|| invalid(3, format!("unknown annotation kind {kind}")))?,
            color: row.get(4)?,
            data: serde_json::from_str(&data).map_err(|e| invalid(5, e.to_string()))?,
            text: row.get(6)?,
        },
        created_at: row.get(7)?,
        updated_at: row.get(8)?,
    })
}

/// All annotations of a document, oldest first, so later ones are drawn on top.
pub fn list(conn: &Connection, document_id: i64) -> AppResult<Vec<Annotation>> {
    let mut stmt = conn.prepare(&format!(
        "{SELECT} WHERE document_id = ?1 ORDER BY page_number, id"
    ))?;
    let annotations = stmt
        .query_map([document_id], from_row)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(annotations)
}

fn get(conn: &Connection, id: i64) -> AppResult<Annotation> {
    conn.query_row(&format!("{SELECT} WHERE id = ?1"), [id], from_row)
        .optional()?
        .ok_or(AppError::AnnotationNotFound(id))
}

pub fn create(
    conn: &Connection,
    document_id: i64,
    input: &AnnotationInput,
) -> AppResult<Annotation> {
    // Gives a clear "no such document" error instead of a foreign key failure.
    documents::get(conn, document_id)?;
    conn.execute(
        "INSERT INTO annotations (document_id, page_number, kind, color, data, text)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            document_id,
            input.page_number,
            input.kind.as_str(),
            input.color,
            input.data.to_string(),
            input.text,
        ],
    )?;
    get(conn, conn.last_insert_rowid())
}

/// Puts a deleted annotation back with its old id and times, for undo.
/// Ids are never reused (AUTOINCREMENT), so the old id is still free.
pub fn restore(conn: &Connection, annotation: &Annotation) -> AppResult<Annotation> {
    documents::get(conn, annotation.document_id)?;
    let input = &annotation.input;
    conn.execute(
        "INSERT INTO annotations (id, document_id, page_number, kind, color, data, text, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![
            annotation.id,
            annotation.document_id,
            input.page_number,
            input.kind.as_str(),
            input.color,
            input.data.to_string(),
            input.text,
            annotation.created_at,
            annotation.updated_at,
        ],
    )?;
    get(conn, annotation.id)
}

/// Changes color, shape or text. Page and kind stay as they were.
pub fn update(conn: &Connection, id: i64, input: &AnnotationInput) -> AppResult<Annotation> {
    let changed = conn.execute(
        "UPDATE annotations
         SET color = ?2, data = ?3, text = ?4, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?1",
        params![id, input.color, input.data.to_string(), input.text],
    )?;
    if changed == 0 {
        return Err(AppError::AnnotationNotFound(id));
    }
    get(conn, id)
}

pub fn delete(conn: &Connection, id: i64) -> AppResult<()> {
    let changed = conn.execute("DELETE FROM annotations WHERE id = ?1", [id])?;
    if changed == 0 {
        return Err(AppError::AnnotationNotFound(id));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_connection;
    use serde_json::json;

    fn note(page: i64, text: &str) -> AnnotationInput {
        AnnotationInput {
            page_number: page,
            kind: AnnotationKind::Note,
            color: "#facc15".into(),
            data: json!({ "x": 10.5, "y": 20 }),
            text: Some(text.into()),
        }
    }

    fn setup() -> (Connection, i64) {
        let conn = test_connection();
        let doc = documents::insert_or_get(&conn, "/books/a.pdf", "a").unwrap();
        (conn, doc.id)
    }

    #[test]
    fn create_then_list_in_page_order() {
        let (conn, doc) = setup();
        create(&conn, doc, &note(5, "later page")).unwrap();
        let first = create(&conn, doc, &note(2, "earlier page")).unwrap();

        let listed = list(&conn, doc).unwrap();

        assert_eq!(listed.len(), 2);
        assert_eq!(listed[0], first);
        assert_eq!(listed[0].input.data, json!({ "x": 10.5, "y": 20 }));
    }

    #[test]
    fn update_changes_text_and_color_only() {
        let (conn, doc) = setup();
        let created = create(&conn, doc, &note(2, "draft")).unwrap();

        let changed = AnnotationInput {
            page_number: 99,
            color: "#60a5fa".into(),
            text: Some("final".into()),
            ..note(2, "")
        };
        let updated = update(&conn, created.id, &changed).unwrap();

        assert_eq!(updated.input.page_number, 2);
        assert_eq!(updated.input.color, "#60a5fa");
        assert_eq!(updated.input.text.as_deref(), Some("final"));
    }

    #[test]
    fn delete_then_restore_brings_back_the_same_annotation() {
        let (conn, doc) = setup();
        let created = create(&conn, doc, &note(3, "keep me")).unwrap();

        delete(&conn, created.id).unwrap();
        assert!(list(&conn, doc).unwrap().is_empty());

        let restored = restore(&conn, &created).unwrap();
        assert_eq!(restored, created);
    }

    #[test]
    fn removing_the_document_removes_its_annotations() {
        let (conn, doc) = setup();
        create(&conn, doc, &note(1, "x")).unwrap();

        documents::remove(&conn, doc).unwrap();

        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM annotations", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 0);
    }

    #[test]
    fn unknown_ids_are_reported() {
        let (conn, _doc) = setup();

        assert!(matches!(
            delete(&conn, 7),
            Err(AppError::AnnotationNotFound(7))
        ));
        assert!(matches!(
            update(&conn, 7, &note(1, "x")),
            Err(AppError::AnnotationNotFound(7))
        ));
        assert!(matches!(
            create(&conn, 42, &note(1, "x")),
            Err(AppError::DocumentNotFound(42))
        ));
    }
}
