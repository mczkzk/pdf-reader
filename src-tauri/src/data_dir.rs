//! Where the app keeps its data, and bringing it along from where it used to be.

use std::fs;
use std::path::Path;

use crate::db::DB_FILE_NAME;

/// The folder name of the app's data before the app was renamed. The system names the folder
/// after the app's identifier, so with the new identifier the app would have looked into a
/// new, empty folder and shown an empty library.
pub const FORMER_DATA_DIR_NAME: &str = "io.github.mczkzk.local-pdf-reader";

/// Moves everything from the former data folder into the current one, once: only when the
/// current one has no library yet and the former one does. A file already in the current
/// folder is never replaced. The former folder is removed when nothing is left in it.
pub fn bring_along(former: &Path, current: &Path) -> std::io::Result<()> {
    if current.join(DB_FILE_NAME).exists() || !former.join(DB_FILE_NAME).exists() {
        return Ok(());
    }
    fs::create_dir_all(current)?;
    for entry in fs::read_dir(former)? {
        let entry = entry?;
        let target = current.join(entry.file_name());
        if !target.exists() {
            fs::rename(entry.path(), target)?;
        }
    }
    // Fails, and is meant to, when something was left behind.
    let _ = fs::remove_dir(former);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folders(name: &str) -> (std::path::PathBuf, std::path::PathBuf) {
        let base =
            std::env::temp_dir().join(format!("pdf-reader-data-dir-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        (base.join("former"), base.join("current"))
    }

    #[test]
    fn the_library_and_what_lies_beside_it_come_along() {
        let (former, current) = folders("move");
        fs::create_dir_all(&former).unwrap();
        fs::write(former.join(DB_FILE_NAME), "library").unwrap();
        fs::write(former.join("settings.json"), "{}").unwrap();
        fs::create_dir_all(former.join("page-pictures")).unwrap();

        bring_along(&former, &current).unwrap();

        assert_eq!(
            fs::read_to_string(current.join(DB_FILE_NAME)).unwrap(),
            "library"
        );
        assert!(current.join("settings.json").is_file());
        assert!(current.join("page-pictures").is_dir());
        assert!(!former.exists());
    }

    #[test]
    fn a_library_already_in_place_is_left_alone() {
        let (former, current) = folders("keep");
        fs::create_dir_all(&former).unwrap();
        fs::create_dir_all(&current).unwrap();
        fs::write(former.join(DB_FILE_NAME), "old").unwrap();
        fs::write(current.join(DB_FILE_NAME), "new").unwrap();

        bring_along(&former, &current).unwrap();

        assert_eq!(
            fs::read_to_string(current.join(DB_FILE_NAME)).unwrap(),
            "new"
        );
        assert_eq!(
            fs::read_to_string(former.join(DB_FILE_NAME)).unwrap(),
            "old"
        );
    }

    #[test]
    fn nothing_happens_without_a_former_library() {
        let (former, current) = folders("none");

        bring_along(&former, &current).unwrap();

        assert!(!current.exists());
    }
}
