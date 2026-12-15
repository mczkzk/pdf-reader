//! A fingerprint of a file's bytes. A PDF that was moved or renamed keeps it; a different PDF
//! (or a different edition of the same book) does not.

use std::io::Read;
use std::path::Path;

use sha2::{Digest, Sha256};

use crate::error::AppResult;

pub fn of_bytes(bytes: &[u8]) -> String {
    hex(Sha256::digest(bytes).as_slice())
}

/// Read in pieces, so a large book is never held in memory just to be compared.
pub fn of_file(path: &Path) -> AppResult<String> {
    let mut file = std::fs::File::open(path)?;
    let mut hasher = Sha256::new();
    let mut piece = [0u8; 64 * 1024];
    loop {
        let read = file.read(&mut piece)?;
        if read == 0 {
            break;
        }
        hasher.update(&piece[..read]);
    }
    Ok(hex(hasher.finalize().as_slice()))
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_and_its_bytes_agree_and_other_bytes_differ() {
        let path =
            std::env::temp_dir().join(format!("content-hash-test-{}.bin", std::process::id()));
        // Longer than one piece, so reading in pieces is covered.
        let bytes: Vec<u8> = (0..200_000u32).map(|n| (n % 251) as u8).collect();
        std::fs::write(&path, &bytes).unwrap();

        let from_file = of_file(&path).unwrap();
        std::fs::remove_file(&path).unwrap();

        assert_eq!(from_file, of_bytes(&bytes));
        assert_eq!(from_file.len(), 64);
        assert_ne!(from_file, of_bytes(&bytes[1..]));
    }
}
