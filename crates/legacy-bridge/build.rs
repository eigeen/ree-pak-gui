//! Embeds the packaged app named by `REE_PAK_APP_ZIP` (`nsh package`'s zip). Without it the bridge builds empty, for
//! `cargo test`, and says so when run.
use std::{env, fs, path::PathBuf};

fn main() {
    println!("cargo:rerun-if-env-changed=REE_PAK_APP_ZIP");
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("app.zip");
    match env::var_os("REE_PAK_APP_ZIP") {
        Some(zip) => {
            println!("cargo:rerun-if-changed={}", PathBuf::from(&zip).display());
            fs::copy(&zip, &out).expect("REE_PAK_APP_ZIP names no readable file");
        }
        None => fs::write(&out, []).unwrap(),
    }
}
