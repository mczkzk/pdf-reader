use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};

use crate::db::documents;
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DisplayMode {
    Single,
    Continuous,
    /// Two pages side by side, like an open book.
    Spread,
}

impl DisplayMode {
    fn as_str(self) -> &'static str {
        match self {
            Self::Single => "single",
            Self::Continuous => "continuous",
            Self::Spread => "spread",
        }
    }

    fn parse(value: &str) -> Option<Self> {
        match value {
            "single" => Some(Self::Single),
            "continuous" => Some(Self::Continuous),
            "spread" => Some(Self::Spread),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ZoomFit {
    Width,
    Page,
}

impl ZoomFit {
    fn as_str(self) -> &'static str {
        match self {
            Self::Width => "width",
            Self::Page => "page",
        }
    }

    fn parse(value: &str) -> Option<Self> {
        match value {
            "width" => Some(Self::Width),
            "page" => Some(Self::Page),
            _ => None,
        }
    }
}

/// Where the reader is in a document, as the viewer sends it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadingPosition {
    pub current_page: i64,
    /// Where the reading line (a little below the top of the screen) is on the current page,
    /// from 0 (top) to 1 (bottom).
    pub scroll_position: f64,
    /// 1 means 100%.
    pub zoom_level: f64,
    pub zoom_fit: Option<ZoomFit>,
    pub display_mode: DisplayMode,
    /// How much of the document has been read, from 0 to 1.
    pub progress: f64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadingProgress {
    #[serde(flatten)]
    pub position: ReadingPosition,
    pub last_read_at: Option<String>,
}

fn from_row(row: &Row<'_>) -> rusqlite::Result<ReadingProgress> {
    // The table only allows known values, so an unknown one means the file was edited by hand.
    // Fall back to the defaults rather than refusing to open the book.
    let display_mode: String = row.get(4)?;
    let zoom_fit: Option<String> = row.get(3)?;
    Ok(ReadingProgress {
        position: ReadingPosition {
            current_page: row.get(0)?,
            scroll_position: row.get(1)?,
            zoom_level: row.get(2)?,
            zoom_fit: zoom_fit.as_deref().and_then(ZoomFit::parse),
            display_mode: DisplayMode::parse(&display_mode).unwrap_or(DisplayMode::Continuous),
            progress: row.get(5)?,
        },
        last_read_at: row.get(6)?,
    })
}

/// `None` when the document has never been opened.
pub fn get(conn: &Connection, document_id: i64) -> AppResult<Option<ReadingProgress>> {
    Ok(conn
        .query_row(
            "SELECT current_page, scroll_position, zoom_level, zoom_fit, display_mode, progress, last_read_at
             FROM reading_progress WHERE document_id = ?1",
            [document_id],
            from_row,
        )
        .optional()?)
}

/// Saves the position and marks the document as read just now.
pub fn save(
    conn: &Connection,
    document_id: i64,
    position: &ReadingPosition,
) -> AppResult<ReadingProgress> {
    // Gives a clear "no such document" error instead of a foreign key failure.
    documents::get(conn, document_id)?;

    conn.execute(
        "INSERT INTO reading_progress
             (document_id, current_page, scroll_position, zoom_level, zoom_fit, display_mode, progress, last_read_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
         ON CONFLICT (document_id) DO UPDATE SET
             current_page = excluded.current_page,
             scroll_position = excluded.scroll_position,
             zoom_level = excluded.zoom_level,
             zoom_fit = excluded.zoom_fit,
             display_mode = excluded.display_mode,
             progress = excluded.progress,
             last_read_at = excluded.last_read_at",
        params![
            document_id,
            position.current_page,
            position.scroll_position,
            position.zoom_level,
            position.zoom_fit.map(ZoomFit::as_str),
            position.display_mode.as_str(),
            position.progress,
        ],
    )?;
    get(conn, document_id)?.ok_or(AppError::DocumentNotFound(document_id))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_connection;

    fn position(page: i64) -> ReadingPosition {
        ReadingPosition {
            current_page: page,
            scroll_position: 0.25,
            zoom_level: 1.5,
            zoom_fit: Some(ZoomFit::Width),
            display_mode: DisplayMode::Single,
            progress: 0.1,
        }
    }

    #[test]
    fn unread_document_has_no_progress() {
        let conn = test_connection();
        let doc = documents::insert_or_get(&conn, "/books/a.pdf", "a").unwrap();

        assert!(get(&conn, doc.id).unwrap().is_none());
    }

    #[test]
    fn save_then_get_returns_same_position() {
        let conn = test_connection();
        let doc = documents::insert_or_get(&conn, "/books/a.pdf", "a").unwrap();

        let saved = save(&conn, doc.id, &position(12)).unwrap();

        assert_eq!(saved.position, position(12));
        assert!(saved.last_read_at.is_some());
        assert_eq!(get(&conn, doc.id).unwrap().unwrap().position, position(12));
    }

    #[test]
    fn saving_again_replaces_the_position() {
        let conn = test_connection();
        let doc = documents::insert_or_get(&conn, "/books/a.pdf", "a").unwrap();
        save(&conn, doc.id, &position(12)).unwrap();

        let fixed_zoom = ReadingPosition {
            zoom_fit: None,
            display_mode: DisplayMode::Continuous,
            ..position(30)
        };
        save(&conn, doc.id, &fixed_zoom).unwrap();

        assert_eq!(get(&conn, doc.id).unwrap().unwrap().position, fixed_zoom);
    }

    #[test]
    fn every_way_of_laying_pages_out_can_be_saved() {
        let conn = test_connection();
        let doc = documents::insert_or_get(&conn, "/books/a.pdf", "a").unwrap();

        // Each must pass the rule the table itself checks, not only the Rust type.
        for display_mode in [
            DisplayMode::Single,
            DisplayMode::Continuous,
            DisplayMode::Spread,
        ] {
            let wanted = ReadingPosition {
                display_mode,
                ..position(3)
            };
            assert_eq!(save(&conn, doc.id, &wanted).unwrap().position, wanted);
        }
    }

    #[test]
    fn saving_marks_document_as_recently_read() {
        let conn = test_connection();
        let older = documents::insert_or_get(&conn, "/books/old.pdf", "old").unwrap();
        let _newer = documents::insert_or_get(&conn, "/books/new.pdf", "new").unwrap();

        save(&conn, older.id, &position(1)).unwrap();

        assert_eq!(documents::list(&conn).unwrap()[0].id, older.id);
    }

    #[test]
    fn out_of_range_values_are_refused() {
        let conn = test_connection();
        let doc = documents::insert_or_get(&conn, "/books/a.pdf", "a").unwrap();

        let page_zero = ReadingPosition {
            current_page: 0,
            ..position(1)
        };
        let scrolled_past_page = ReadingPosition {
            scroll_position: 1.5,
            ..position(1)
        };

        assert!(matches!(
            save(&conn, doc.id, &page_zero),
            Err(AppError::Database(_))
        ));
        assert!(matches!(
            save(&conn, doc.id, &scrolled_past_page),
            Err(AppError::Database(_))
        ));
    }

    #[test]
    fn unknown_document_is_reported() {
        let conn = test_connection();

        assert!(matches!(
            save(&conn, 42, &position(1)),
            Err(AppError::DocumentNotFound(42))
        ));
    }
}
