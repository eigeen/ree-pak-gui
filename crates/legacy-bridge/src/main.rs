//! The old app's updaters replace its one executable with this one. It unpacks the packaged app it carries beside
//! itself, once, and starts it; later it only starts it, so the user's shortcut to the old executable keeps working
//! while the packaged app updates itself.
#![cfg_attr(not(test), windows_subsystem = "windows")]

use std::{
    io::Cursor,
    path::{Path, PathBuf},
    process::Command,
};

/// The packaged app's directory, as the top directory of its zip.
const APP_DIR: &str = "REE Pak Tool";
const APP_EXE: &str = "REE Pak Tool.exe";
const RELEASES: &str = "https://github.com/eigeen/ree-pak-gui-update/releases/latest";

static APP_ZIP: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/app.zip"));

fn main() {
    if let Err(error) = run() {
        show_error(&format!(
            "无法启动新版 REE Pak Tool：{error}\n请从 {RELEASES} 下载。\n\nREE Pak Tool could not start: {error}\nDownload it from {RELEASES}."
        ));
    }
}

fn run() -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|error| error.to_string())?;
    let dir = exe.parent().ok_or("the executable has no folder")?;
    let program = match installed(dir) {
        Some(program) => program,
        None => unpack(APP_ZIP, dir).map_err(|error| error.to_string())?,
    };
    Command::new(&program)
        .current_dir(program.parent().unwrap())
        .spawn()
        .map_err(|error| error.to_string())?;
    Ok(())
}

/// The packaged app beside the bridge, when it is there.
fn installed(dir: &Path) -> Option<PathBuf> {
    let program = dir.join(APP_DIR).join(APP_EXE);
    program.is_file().then_some(program)
}

/// Unpacks `zip` (top directory [`APP_DIR`]) into `dir` and returns the app's executable. It is unpacked in a scratch
/// directory beside and moved into place, so an interrupted run leaves no half app; one left by an older failure is
/// replaced.
fn unpack(zip: &[u8], dir: &Path) -> std::io::Result<PathBuf> {
    if zip.is_empty() {
        return Err(std::io::Error::other("this build carries no app"));
    }
    let scratch = tempfile::Builder::new().prefix(".ree-pak-tool-").tempdir_in(dir)?;
    zip::ZipArchive::new(Cursor::new(zip))
        .and_then(|mut archive| archive.extract(scratch.path()))
        .map_err(std::io::Error::other)?;
    let target = dir.join(APP_DIR);
    if target.exists() {
        std::fs::remove_dir_all(&target)?;
    }
    std::fs::rename(scratch.path().join(APP_DIR), &target)?;
    installed(dir).ok_or_else(|| std::io::Error::other(format!("the app has no {APP_EXE}")))
}

#[cfg(windows)]
fn show_error(message: &str) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{MB_ICONERROR, MB_OK, MessageBoxW};
    let wide = |text: &str| text.encode_utf16().chain([0]).collect::<Vec<u16>>();
    let (text, caption) = (wide(message), wide("REE Pak Tool"));
    unsafe { MessageBoxW(std::ptr::null_mut(), text.as_ptr(), caption.as_ptr(), MB_OK | MB_ICONERROR) };
}

#[cfg(not(windows))]
fn show_error(message: &str) {
    eprintln!("{message}");
}

#[cfg(test)]
mod tests;
