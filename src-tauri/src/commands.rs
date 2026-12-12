use serde::Serialize;
use tauri::State;

use crate::db::Database;
use crate::error::AppResult;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseInfo {
    pub path: String,
    pub schema_version: i64,
}

#[tauri::command]
pub fn get_database_info(db: State<'_, Database>) -> AppResult<DatabaseInfo> {
    Ok(DatabaseInfo {
        path: db.path().to_string_lossy().into_owned(),
        schema_version: db.schema_version()?,
    })
}
