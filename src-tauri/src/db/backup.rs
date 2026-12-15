use std::path::Path;

use rusqlite::backup::Progress;
use rusqlite::{Connection, MAIN_DB};

use super::migrations;
use crate::error::{AppError, AppResult};

/// Writes a copy of the whole library (entries, reading positions, annotations, bookmarks,
/// translations, summaries) to `dest`. The PDF files themselves are not included. A file already at `dest` is replaced.
/// For a backup the reader saves, the save dialog has asked about that; the app's own copies
/// (before a restore, before a migration) are given names that are not in use.
///
/// The copy is first written under another name next to `dest` and only then moved into place:
/// if writing fails halfway (a full disk, say), a good backup already at `dest` is still there.
pub fn export(conn: &Connection, dest: &Path) -> AppResult<()> {
    let mut partial = dest.as_os_str().to_owned();
    partial.push(".partial");
    let partial = Path::new(&partial);
    if partial.exists() {
        std::fs::remove_file(partial)?;
    }
    let written = conn
        .execute("VACUUM INTO ?1", [partial.to_string_lossy()])
        .map_err(AppError::from)
        .and_then(|_| Ok(std::fs::rename(partial, dest)?));
    if written.is_err() {
        let _ = std::fs::remove_file(partial);
    }
    written
}

/// How many of the app's own daily backups are kept in the folder the reader chose.
pub const AUTO_BACKUPS_KEPT: usize = 7;
const AUTO_PREFIX: &str = "pdf-reader-auto-";

/// The name of the automatic backup of one day (`day` as `2026-01-31`), or `None` if `day` is
/// not a date written that way. The name is made here, so nothing else can end up in it.
pub fn auto_backup_name(day: &str) -> Option<String> {
    let shaped = day.len() == 10
        && day.bytes().enumerate().all(|(i, b)| match i {
            4 | 7 => b == b'-',
            _ => b.is_ascii_digit(),
        });
    shaped.then(|| format!("{AUTO_PREFIX}{day}.db"))
}

/// Whether a file name is one `auto_backup_name` makes. Only such files are ever removed.
fn is_auto_backup(name: &str) -> bool {
    name.strip_prefix(AUTO_PREFIX)
        .and_then(|rest| rest.strip_suffix(".db"))
        .is_some_and(|day| auto_backup_name(day).is_some())
}

/// Removes the oldest automatic backups in `folder`, keeping the newest `keep`. Files with any
/// other name (the reader's own backups, anything else in the folder) are left alone.
pub fn prune_auto_backups(folder: &Path, keep: usize) -> AppResult<()> {
    let mut names: Vec<String> = std::fs::read_dir(folder)?
        .filter_map(|entry| entry.ok()?.file_name().into_string().ok())
        .filter(|name| is_auto_backup(name))
        .collect();
    // The date in the name sorts like the date itself.
    names.sort();
    let extra = names.len().saturating_sub(keep);
    for name in &names[..extra] {
        std::fs::remove_file(folder.join(name))?;
    }
    Ok(())
}

/// Replaces the library with the one in `backup`.
/// The current library is first written to `safety_copy`, so a wrong restore can be undone by
/// restoring that file. A backup from an older version of the app is brought up to date on a
/// copy in `work_dir`; the backup file itself is never changed.
pub fn import(
    conn: &mut Connection,
    backup: &Path,
    work_dir: &Path,
    safety_copy: &Path,
) -> AppResult<()> {
    let staged = work_dir.join("restore-staging.db");
    remove_staged(&staged);
    std::fs::copy(backup, &staged)?;

    let result = (|| {
        {
            let mut source = Connection::open(&staged)?;
            ensure_library(&source, backup)?;
            source.pragma_update(None, "foreign_keys", true)?;
            migrations::run(&mut source, &staged)?;
            ensure_complete(&source)?;
        }
        export(conn, safety_copy)?;
        conn.restore(MAIN_DB, &staged, None::<fn(Progress)>)?;
        Ok(())
    })();

    remove_staged(&staged);
    result
}

/// Any file can be picked in the dialog, so check it really is a library from this app before
/// it replaces anything.
fn ensure_library(conn: &Connection, path: &Path) -> AppResult<()> {
    let not_a_backup = || AppError::NotABackup(path.to_string_lossy().into_owned());
    let has_documents: bool = conn
        .query_row(
            "SELECT EXISTS (SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'documents')",
            [],
            |row| row.get(0),
        )
        .map_err(|_| not_a_backup())?;
    if has_documents {
        Ok(())
    } else {
        Err(not_a_backup())
    }
}

/// A file can carry the newest version number and still lack tables (cut short, or edited by
/// hand). Restoring it would leave a library that cannot even be listed, so it is checked on the
/// staged copy, before the reader's own library is touched.
fn ensure_complete(conn: &Connection) -> AppResult<()> {
    const TABLES: [&str; 7] = [
        "documents",
        "reading_progress",
        "annotations",
        "bookmarks",
        "page_translations",
        "summaries",
        "covers",
    ];
    for table in TABLES {
        let found: bool = conn.query_row(
            "SELECT EXISTS (SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1)",
            [table],
            |row| row.get(0),
        )?;
        if !found {
            return Err(AppError::BrokenBackup(format!("{table} がありません")));
        }
    }
    let health: String = conn.query_row("PRAGMA integrity_check", [], |row| row.get(0))?;
    if health != "ok" {
        return Err(AppError::BrokenBackup(health));
    }
    Ok(())
}

/// The staged copy and the copies migrations make of it before changing it.
fn remove_staged(staged: &Path) {
    let _ = std::fs::remove_file(staged);
    for version in 1..=migrations::latest_version() {
        let _ = std::fs::remove_file(staged.with_extension(format!("v{version}.bak.db")));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::documents;

    fn temp_dir(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "local-pdf-reader-backup-{name}-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn library(path: &Path) -> Connection {
        let mut conn = Connection::open(path).unwrap();
        conn.pragma_update(None, "foreign_keys", true).unwrap();
        migrations::run(&mut conn, path).unwrap();
        conn
    }

    fn titles(conn: &Connection) -> Vec<String> {
        documents::list(conn)
            .unwrap()
            .into_iter()
            .map(|d| d.title)
            .collect()
    }

    #[test]
    fn a_backup_with_a_table_missing_is_refused_and_changes_nothing() {
        let dir = temp_dir("incomplete");
        let mut conn = library(&dir.join("library.db"));
        documents::insert_or_get(&conn, "/books/a.pdf", "kept").unwrap();
        export(&conn, &dir.join("backup.db")).unwrap();
        // The newest version number, but one table gone.
        Connection::open(dir.join("backup.db"))
            .unwrap()
            .execute("DROP TABLE reading_progress", [])
            .unwrap();

        let result = import(
            &mut conn,
            &dir.join("backup.db"),
            &dir,
            &dir.join("before-restore.db"),
        );

        assert!(matches!(result, Err(AppError::BrokenBackup(_))));
        assert_eq!(titles(&conn), ["kept"]);
        assert!(!dir.join("before-restore.db").exists());
    }

    #[test]
    fn exporting_over_an_older_backup_replaces_it_and_leaves_nothing_else() {
        let dir = temp_dir("overwrite");
        let conn = library(&dir.join("library.db"));
        export(&conn, &dir.join("backup.db")).unwrap();
        documents::insert_or_get(&conn, "/books/a.pdf", "added later").unwrap();
        export(&conn, &dir.join("backup.db")).unwrap();

        let backup = Connection::open(dir.join("backup.db")).unwrap();
        assert_eq!(titles(&backup), ["added later"]);
        assert!(!dir.join("backup.db.partial").exists());
    }

    #[test]
    fn only_the_newest_automatic_backups_are_kept_and_other_files_are_left() {
        let dir = temp_dir("prune");
        for name in [
            "pdf-reader-auto-2026-01-01.db",
            "pdf-reader-auto-2026-01-02.db",
            "pdf-reader-auto-2026-01-03.db",
            "pdf-reader-backup-2025-12-01.db",
            "pdf-reader-auto-notes.db",
            "book.pdf",
        ] {
            std::fs::write(dir.join(name), b"x").unwrap();
        }

        prune_auto_backups(&dir, 2).unwrap();

        let mut left: Vec<String> = std::fs::read_dir(&dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        left.sort();
        assert_eq!(
            left,
            [
                "book.pdf",
                "pdf-reader-auto-2026-01-02.db",
                "pdf-reader-auto-2026-01-03.db",
                "pdf-reader-auto-notes.db",
                "pdf-reader-backup-2025-12-01.db",
            ]
        );
    }

    #[test]
    fn a_day_that_is_not_a_date_makes_no_file_name() {
        assert_eq!(
            auto_backup_name("2026-01-31").as_deref(),
            Some("pdf-reader-auto-2026-01-31.db")
        );
        assert_eq!(auto_backup_name("../../etc/x"), None);
        assert_eq!(auto_backup_name("2026-1-31"), None);
    }

    #[test]
    fn export_then_import_brings_the_library_back() {
        let dir = temp_dir("roundtrip");
        let mut conn = library(&dir.join("library.db"));
        documents::insert_or_get(&conn, "/books/a.pdf", "kept").unwrap();
        export(&conn, &dir.join("backup.db")).unwrap();

        // Change the library after the backup, then restore it.
        documents::insert_or_get(&conn, "/books/b.pdf", "added later").unwrap();
        let safety = dir.join("before-restore.db");
        import(&mut conn, &dir.join("backup.db"), &dir, &safety).unwrap();

        assert_eq!(titles(&conn), ["kept"]);
        // The library as it was just before the restore is kept aside.
        let before = Connection::open(&safety).unwrap();
        assert_eq!(titles(&before).len(), 2);
        // Nothing is left behind in the working folder.
        assert!(!dir.join("restore-staging.db").exists());
    }

    #[test]
    fn backup_from_an_older_version_is_upgraded_on_import() {
        let dir = temp_dir("older");
        let old = Connection::open(dir.join("old.db")).unwrap();
        old.execute_batch(include_str!("../../migrations/0001_init.sql"))
            .unwrap();
        old.pragma_update(None, "user_version", 1).unwrap();
        old.execute(
            "INSERT INTO documents (file_path, title, page_count) VALUES ('/books/old.pdf', 'old book', 3)",
            [],
        )
        .unwrap();
        drop(old);
        let original = std::fs::read(dir.join("old.db")).unwrap();

        let mut conn = library(&dir.join("library.db"));
        import(&mut conn, &dir.join("old.db"), &dir, &dir.join("safety.db")).unwrap();

        assert_eq!(titles(&conn), ["old book"]);
        assert_eq!(
            migrations::current_version(&conn).unwrap(),
            migrations::latest_version()
        );
        // The user's backup file is untouched.
        assert_eq!(std::fs::read(dir.join("old.db")).unwrap(), original);
    }

    #[test]
    fn a_file_that_is_not_a_library_is_refused() {
        let dir = temp_dir("not-a-library");
        let mut conn = library(&dir.join("library.db"));
        documents::insert_or_get(&conn, "/books/a.pdf", "kept").unwrap();
        std::fs::write(dir.join("notes.txt"), b"just some text").unwrap();
        let empty = dir.join("empty.db");
        Connection::open(&empty)
            .unwrap()
            .execute_batch("CREATE TABLE other (x)")
            .unwrap();

        for path in [dir.join("notes.txt"), empty] {
            let result = import(&mut conn, &path, &dir, &dir.join("safety.db"));
            assert!(matches!(result, Err(AppError::NotABackup(_))), "{result:?}");
        }
        assert_eq!(titles(&conn), ["kept"]);
    }

    #[test]
    fn backup_from_a_newer_app_is_refused() {
        let dir = temp_dir("newer");
        let newer = library(&dir.join("newer.db"));
        newer
            .pragma_update(None, "user_version", migrations::latest_version() + 1)
            .unwrap();
        drop(newer);
        let mut conn = library(&dir.join("library.db"));

        let result = import(
            &mut conn,
            &dir.join("newer.db"),
            &dir,
            &dir.join("safety.db"),
        );

        assert!(matches!(result, Err(AppError::SchemaTooNew { .. })));
    }
}
