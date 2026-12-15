use rusqlite::{Connection, params};
use serde::Serialize;

use crate::db::documents;
use crate::error::{AppError, AppResult};

// A cover is about 100 points wide, so a few tens of kilobytes. Far more than that is not a
// cover, and every one of them is loaded with the library.
const MAX_IMAGE_CHARS: usize = 400_000;
const IMAGE_START: &str = "data:image/jpeg;base64,";

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Cover {
    pub document_id: i64,
    pub image: String,
}

/// The covers of all books that have one.
pub fn list(conn: &Connection) -> AppResult<Vec<Cover>> {
    let mut stmt = conn.prepare("SELECT document_id, image FROM covers ORDER BY document_id")?;
    let covers = stmt
        .query_map([], |row| {
            Ok(Cover {
                document_id: row.get(0)?,
                image: row.get(1)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(covers)
}

/// Saves a book's cover, replacing an earlier one.
pub fn save(conn: &Connection, document_id: i64, image: &str) -> AppResult<()> {
    // The text is put into the page as a picture's address, so only a picture is accepted.
    if !image.starts_with(IMAGE_START) || image.len() > MAX_IMAGE_CHARS {
        return Err(AppError::BadRequest("表紙の画像ではありません".into()));
    }
    documents::get(conn, document_id)?;
    conn.execute(
        "INSERT INTO covers (document_id, image) VALUES (?1, ?2)
         ON CONFLICT (document_id) DO UPDATE SET
             image = excluded.image,
             created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')",
        params![document_id, image],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_connection;

    const PICTURE: &str = "data:image/jpeg;base64,AAAA";

    #[test]
    fn save_replace_and_list() {
        let conn = test_connection();
        let doc = documents::insert_or_get(&conn, "/books/a.pdf", "a").unwrap();
        assert!(list(&conn).unwrap().is_empty());

        save(&conn, doc.id, PICTURE).unwrap();
        save(&conn, doc.id, "data:image/jpeg;base64,BBBB").unwrap();

        let covers = list(&conn).unwrap();
        assert_eq!(covers.len(), 1);
        assert_eq!(covers[0].image, "data:image/jpeg;base64,BBBB");
    }

    #[test]
    fn only_a_small_picture_of_a_known_book_is_accepted() {
        let conn = test_connection();
        let doc = documents::insert_or_get(&conn, "/books/a.pdf", "a").unwrap();

        assert!(save(&conn, doc.id, "javascript:alert(1)").is_err());
        assert!(save(&conn, doc.id, "data:text/html;base64,AAAA").is_err());
        let huge = format!("{PICTURE}{}", "A".repeat(MAX_IMAGE_CHARS));
        assert!(save(&conn, doc.id, &huge).is_err());
        assert!(save(&conn, doc.id + 1, PICTURE).is_err());
        assert!(list(&conn).unwrap().is_empty());
    }

    #[test]
    fn the_cover_goes_with_the_book_and_when_its_file_is_changed() {
        let conn = test_connection();
        let kept = documents::insert_or_get(&conn, "/books/a.pdf", "a").unwrap();
        let removed = documents::insert_or_get(&conn, "/books/b.pdf", "b").unwrap();
        save(&conn, kept.id, PICTURE).unwrap();
        save(&conn, removed.id, PICTURE).unwrap();

        documents::remove(&conn, removed.id).unwrap();
        assert_eq!(list(&conn).unwrap().len(), 1);

        // Another file may be another edition, with another first page.
        documents::relink(&conn, kept.id, "/books/a2.pdf").unwrap();
        assert!(list(&conn).unwrap().is_empty());
    }
}
