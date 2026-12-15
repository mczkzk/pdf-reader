//! Choices about this Mac that must outlast the window's own storage and must not travel with
//! the library: kept in a small file beside the database.
//!
//! Not in the web view's storage: that is kept per address the window is loaded from, so the
//! app run while developing and the built app each had their own, and it can be cleared without
//! the app knowing. Not in the database: restoring a backup would bring back the choices of
//! the day the backup was made.

use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::error::AppResult;

pub const SETTINGS_FILE_NAME: &str = "settings.json";

/// Where the library is copied to by itself. `folder: None` means the reader turned it off,
/// which is not the same as never having chosen (no entry in the file at all).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AutoBackupChoice {
    pub folder: Option<String>,
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SettingsFile {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    auto_backup: Option<AutoBackupChoice>,
}

pub struct Settings {
    path: PathBuf,
    // One read-change-write at a time.
    lock: Mutex<()>,
}

impl Settings {
    pub fn at(path: PathBuf) -> Self {
        Self {
            path,
            lock: Mutex::new(()),
        }
    }

    pub fn auto_backup(&self) -> AppResult<Option<AutoBackupChoice>> {
        let _guard = self.guard();
        Ok(self.read()?.auto_backup)
    }

    pub fn set_auto_backup(&self, folder: Option<String>) -> AppResult<()> {
        let _guard = self.guard();
        let mut file = self.read()?;
        file.auto_backup = Some(AutoBackupChoice { folder });
        self.write(&file)
    }

    fn guard(&self) -> std::sync::MutexGuard<'_, ()> {
        // Nothing is kept in memory, so the file is whole even if a thread panicked here.
        self.lock
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn read(&self) -> AppResult<SettingsFile> {
        match fs::read_to_string(&self.path) {
            // A file that cannot be understood is treated as no choices made: the reader is
            // asked again, which is better than an app that does not start.
            Ok(text) => Ok(serde_json::from_str(&text).unwrap_or_default()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(SettingsFile::default()),
            Err(e) => Err(e.into()),
        }
    }

    fn write(&self, file: &SettingsFile) -> AppResult<()> {
        let text = serde_json::to_string_pretty(file).map_err(std::io::Error::other)?;
        // Written beside the file and moved into place, so a crash halfway leaves the old one.
        let partial = self.path.with_extension("json.partial");
        fs::write(&partial, text)?;
        fs::rename(&partial, &self.path)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn settings(name: &str) -> Settings {
        let path = std::env::temp_dir().join(format!(
            "local-pdf-reader-settings-{name}-{}.json",
            std::process::id()
        ));
        let _ = fs::remove_file(&path);
        Settings::at(path)
    }

    #[test]
    fn nothing_chosen_until_something_is() {
        assert_eq!(settings("empty").auto_backup().unwrap(), None);
    }

    #[test]
    fn a_chosen_folder_is_there_for_the_next_run() {
        let first = settings("kept");
        first
            .set_auto_backup(Some("/Volumes/Disk/backups".into()))
            .unwrap();

        let next_run = Settings::at(first.path.clone());
        assert_eq!(
            next_run.auto_backup().unwrap(),
            Some(AutoBackupChoice {
                folder: Some("/Volumes/Disk/backups".into())
            })
        );
    }

    #[test]
    fn turned_off_is_remembered_as_such_not_as_never_chosen() {
        let settings = settings("off");
        settings.set_auto_backup(Some("/backups".into())).unwrap();
        settings.set_auto_backup(None).unwrap();

        assert_eq!(
            settings.auto_backup().unwrap(),
            Some(AutoBackupChoice { folder: None })
        );
    }

    #[test]
    fn a_file_that_cannot_be_read_as_settings_counts_as_nothing_chosen() {
        let settings = settings("broken");
        fs::write(&settings.path, "not json").unwrap();

        assert_eq!(settings.auto_backup().unwrap(), None);
        // And can be written over.
        settings.set_auto_backup(Some("/backups".into())).unwrap();
        assert!(settings.auto_backup().unwrap().is_some());
    }
}
