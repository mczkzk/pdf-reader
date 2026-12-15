//! Pictures of pages, handed to an outside AI through the clipboard.
//!
//! One picture can be copied as such, but several cannot. So each page is saved as a file in a
//! folder of the app's own, and the files are copied the way Finder copies files: pasting them
//! into a chat attaches them all.

use std::path::PathBuf;

use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};

fn folder(app: &AppHandle) -> AppResult<PathBuf> {
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| AppError::AppDataDir(e.to_string()))?
        .join("pages-to-ask");
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}

/// Removes the pictures of the last question, so the next one starts empty.
#[tauri::command]
pub fn clear_page_pictures(app: AppHandle) -> AppResult<()> {
    let dir = folder(&app)?;
    for entry in std::fs::read_dir(&dir)? {
        let path = entry?.path();
        if path.extension().is_some_and(|e| e == "png") {
            std::fs::remove_file(path)?;
        }
    }
    Ok(())
}

/// Saves one page's picture (PNG bytes as the request body, the page number in the `x-page`
/// header). The file name is made here from the number, never taken from the caller.
#[tauri::command]
pub fn save_page_picture(app: AppHandle, request: Request<'_>) -> AppResult<()> {
    let page: u32 = request
        .headers()
        .get("x-page")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse().ok())
        .ok_or_else(|| AppError::BadRequest("x-page".into()))?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err(AppError::BadRequest("body".into()));
    };
    if !bytes.starts_with(b"\x89PNG") {
        return Err(AppError::BadRequest("png".into()));
    }
    // Set when the picture is a part of the page: several parts of one page are told apart by it.
    let part: Option<u32> = request
        .headers()
        .get("x-part")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse().ok());
    std::fs::write(folder(&app)?.join(file_name(page, part)), bytes)?;
    Ok(())
}

/// Copies the saved pictures, in page order. Returns how many there were.
/// Only the pictures: putting a question on the clipboard with them was tried, and a chat that
/// is given both takes the pictures and drops the text.
#[tauri::command]
pub fn copy_page_pictures(app: AppHandle) -> AppResult<usize> {
    let mut files: Vec<PathBuf> = std::fs::read_dir(folder(&app)?)?
        .filter_map(|entry| entry.ok().map(|e| e.path()))
        .filter(|path| path.extension().is_some_and(|e| e == "png"))
        .collect();
    files.sort();
    copy_files(&files)?;
    Ok(files.len())
}

/// Zero-padded, so sorting by name is sorting by page.
fn file_name(page: u32, part: Option<u32>) -> String {
    match part {
        // Zero-padded too, and after the page, so parts follow in page order, then their own.
        Some(part) => format!("page-{page:05}-part-{part:02}.png"),
        None => format!("page-{page:05}.png"),
    }
}

#[cfg(target_os = "macos")]
fn copy_files(files: &[PathBuf]) -> AppResult<()> {
    use objc2::rc::Retained;
    use objc2::runtime::ProtocolObject;
    use objc2_app_kit::{NSPasteboard, NSPasteboardWriting};
    use objc2_foundation::{NSArray, NSString, NSURL};

    let items: Vec<Retained<ProtocolObject<dyn NSPasteboardWriting>>> = files
        .iter()
        .map(|path| {
            let url = NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy()));
            ProtocolObject::from_retained(url)
        })
        .collect();
    let pasteboard = NSPasteboard::generalPasteboard();
    pasteboard.clearContents();
    if pasteboard.writeObjects(&NSArray::from_retained_slice(&items)) {
        Ok(())
    } else {
        Err(AppError::Clipboard)
    }
}

#[cfg(not(target_os = "macos"))]
fn copy_files(_files: &[PathBuf]) -> AppResult<()> {
    Err(AppError::Clipboard)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn file_names_sort_in_page_order() {
        let mut names = vec![
            file_name(120, None),
            file_name(9, None),
            file_name(34, None),
        ];
        names.sort();
        assert_eq!(
            names,
            [
                file_name(9, None),
                file_name(34, None),
                file_name(120, None)
            ]
        );
    }

    #[test]
    fn parts_of_one_page_each_get_a_file_and_sort_by_page_then_part() {
        let mut names = vec![
            file_name(12, Some(3)),
            file_name(5, Some(10)),
            file_name(5, Some(2)),
        ];
        names.sort();
        assert_eq!(
            names,
            [
                file_name(5, Some(2)),
                file_name(5, Some(10)),
                file_name(12, Some(3))
            ]
        );
    }
}
