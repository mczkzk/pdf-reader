use serde::{Serialize, Serializer};

// The messages are in Japanese because they are shown to the reader as they are (the UI is
// Japanese): Tauri sends a failed command's error to the frontend as this text.
#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("データベースでエラーが起きました: {0}")]
    Database(#[from] rusqlite::Error),

    #[error("データベースをバージョン {version} の形に更新できませんでした: {source}")]
    Migration {
        version: i64,
        source: rusqlite::Error,
    },

    #[error(
        "このデータは、より新しいバージョンのアプリで作られています (データの形式 {found}、このアプリが扱えるのは {supported} まで)"
    )]
    SchemaTooNew { found: i64, supported: i64 },

    #[error("前の処理が異常終了したため、データベースを使えません。アプリを起動し直してください")]
    DatabaseLockPoisoned,

    #[error("ファイルを読み書きできませんでした: {0}")]
    Io(#[from] std::io::Error),

    #[error("この本は本棚にありません (id {0})")]
    DocumentNotFound(i64),

    #[error("ファイルが {0} に見つかりません。移動または削除された可能性があります")]
    FileMissing(String),

    #[error("{0} は PDF ファイルではありません")]
    NotAPdf(String),

    #[error("{0} は、このアプリのバックアップではありません")]
    NotABackup(String),

    #[error("{0} は今使っているデータそのものです。バックアップは別の名前で保存してください")]
    BackupOverLibrary(String),

    #[error("バックアップの中身が足りないか壊れているため、戻せません ({0})")]
    BrokenBackup(String),

    #[error(
        "途中でデータがバックアップの内容に置き換わったため、取りやめました。もう一度やり直してください"
    )]
    LibraryReplaced,

    #[error("このブックマークは見つかりません (id {0})")]
    BookmarkNotFound(i64),

    #[error("この注釈は見つかりません (id {0})")]
    AnnotationNotFound(i64),

    #[error("{0} は、すでに別の本として本棚にあります")]
    AlreadyInLibrary(String),

    #[error("画像をクリップボードに入れられませんでした")]
    Clipboard,

    #[error("アプリの内部でやりとりが正しくありません ({0})")]
    BadRequest(String),

    #[error("アプリのデータを置くフォルダが見つかりません: {0}")]
    AppDataDir(String),

    #[error(transparent)]
    Kindle(#[from] crate::kindle::KindleError),

    #[error("アプリの内部でエラーが起きました: {0}")]
    App(#[from] tauri::Error),
}

// Tauri sends command errors to the UI as JSON, so the error is sent as its message text.
impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}

pub type AppResult<T> = Result<T, AppError>;
