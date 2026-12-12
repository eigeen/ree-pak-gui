use std::io::Write;

use super::*;

/// A zip laid out as `nsh package` writes one: everything under [`APP_DIR`].
fn app_zip() -> Vec<u8> {
    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let options = zip::write::SimpleFileOptions::default();
    for (name, body) in [(format!("{APP_DIR}/{APP_EXE}"), "exe"), (format!("{APP_DIR}/nsh/app.json"), "{}")] {
        zip.start_file(name, options).unwrap();
        zip.write_all(body.as_bytes()).unwrap();
    }
    zip.finish().unwrap().into_inner()
}

#[test]
fn unpacks_the_app_beside_and_leaves_no_scratch() {
    let dir = tempfile::tempdir().unwrap();
    let program = unpack(&app_zip(), dir.path()).unwrap();
    assert_eq!(program, dir.path().join(APP_DIR).join(APP_EXE));
    assert!(dir.path().join(APP_DIR).join("nsh/app.json").is_file());
    let names: Vec<_> = std::fs::read_dir(dir.path()).unwrap().map(|entry| entry.unwrap().file_name()).collect();
    assert_eq!(names, [APP_DIR], "only the app is left beside the bridge");
}

#[test]
fn replaces_an_app_folder_left_without_its_executable() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(dir.path().join(APP_DIR).join("stale")).unwrap();
    assert!(installed(dir.path()).is_none());
    unpack(&app_zip(), dir.path()).unwrap();
    assert!(!dir.path().join(APP_DIR).join("stale").exists());
    assert!(installed(dir.path()).is_some());
}
