use std::path::{Path, PathBuf};
use std::process::Command;

fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        build_swift();
    }
    tauri_build::build()
}

/// Compiles the one part that has to be Swift (see swift/translation.swift) and links it in.
fn build_swift() {
    const SOURCE: &str = "swift/translation.swift";
    println!("cargo:rerun-if-changed={SOURCE}");

    let out_dir = PathBuf::from(std::env::var("OUT_DIR").expect("set by cargo"));
    let arch = match std::env::var("CARGO_CFG_TARGET_ARCH").as_deref() {
        Ok("aarch64") => "arm64".to_string(),
        Ok(other) => other.to_string(),
        Err(e) => panic!("no target architecture: {e}"),
    };
    let sdk = output(Command::new("xcrun").args(["--sdk", "macosx", "--show-sdk-path"]));
    let swiftc = output(Command::new("xcrun").args(["--find", "swiftc"]));
    output(
        Command::new(&swiftc)
            .args(["-emit-library", "-static", "-parse-as-library", "-O"])
            .args(["-module-name", "MacTranslation", "-sdk", &sdk])
            // The oldest macOS that ScreenCaptureKit, which the app is linked with, exists on.
            .args(["-target", &format!("{arch}-apple-macosx12.3")])
            .arg("-o")
            .arg(out_dir.join("libmac_translation.a"))
            .arg(SOURCE),
    );

    println!("cargo:rustc-link-search=native={}", out_dir.display());
    println!("cargo:rustc-link-lib=static=mac_translation");
    println!("cargo:rustc-link-search=native={sdk}/usr/lib/swift");
    if let Some(usr) = Path::new(&swiftc).ancestors().nth(2) {
        println!(
            "cargo:rustc-link-search=native={}/lib/swift/macosx",
            usr.display()
        );
    }
    // Where macOS keeps its own copy of what Swift needs to run.
    println!("cargo:rustc-link-arg=-Wl,-rpath,/usr/lib/swift");
    // Weak: a Mac too old to have it must still be able to start the app.
    println!("cargo:rustc-link-arg=-Wl,-weak_framework,Translation");
}

fn output(command: &mut Command) -> String {
    let result = command
        .output()
        .unwrap_or_else(|e| panic!("could not run {command:?}: {e}"));
    assert!(
        result.status.success(),
        "{command:?} failed:\n{}",
        String::from_utf8_lossy(&result.stderr)
    );
    String::from_utf8_lossy(&result.stdout).trim().to_string()
}
