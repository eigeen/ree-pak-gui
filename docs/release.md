# Releasing

1. Raise `version` (and `build`) in `nsh.json` and add its section to `CHANGELOG.md` and `CHANGELOG.zh-CN.md`;
   the release notes are those sections.
2. Push the tag `v<version>`. CI checks, tests, runs `scripts/release.ps1` and drafts the release.
3. Look over the draft and publish it. An update is offered only then: the app reads
   `releases/latest/download/latest.json`, which skips drafts and prereleases.

| File | For |
| --- | --- |
| `ree-pak-tool-<v>-windows-x86_64-setup.exe` | Installing by hand |
| `ree-pak-tool-<v>-windows-x86_64-portable.zip` | Running from any folder, and the app's own updates |
| `latest.json`, `notes.zh.md` | The app's update check, and its notes in Chinese |

`scripts/release.ps1` runs the same way on a Windows machine with nsh, Rust and Inno Setup 6.

## Moving users of the single-file app

Up to 0.6 the app was one executable that replaced itself; the packaged app is a folder. Version 0.6.1 moves its users: it
is the bridge (`crates/legacy-bridge`), an executable that carries the packaged app. On its first run it unpacks
`REE Pak Tool\` beside itself and starts it; afterwards it only starts it, so the user's shortcut keeps working while the
packaged app updates itself.

It is released once, after 0.7.0:

1. Run `scripts/bridge.ps1 -App <the zip of the 0.7.0 release>`.
2. Publish its zip as `v0.6.1` in `eigeen/ree-pak-gui-update`, with `crates/legacy-bridge/RELEASE.md` as the notes, which
   0.6 shows before updating.

How the old versions find it:

- 0.6.0 checks the releases of the update repository and prefers a later 0.6.x to anything newer. Its Linux and macOS
  builds find no file there and stay.
- 0.4 reads `update.json` in that repository, which moves it to the 0.6.0 released there, and from there on as above.
  Leave that file and that release as they are.
- 0.5 checks the main repository but cannot install what it finds, 0.6.0 included. Its users download by hand.

That repository gets no releases after 0.6.1; it keeps serving the file name lists.

## How the app updates itself

- It checks at startup, and from Settings. A startup check shows a dialog only for a newer version, and not for one the
  user chose to skip.
- The installer installs for the user alone, so the app can replace its own folder without administrator rights. In a
  folder it cannot write, the dialog opens the download instead.
- An update replaces everything in the app's folder. Settings, logs and caches are in the user's application data, or
  in the folder chosen in Settings, which cannot be inside the app's.

## Signing updates

Updates are checked against the release's hashes over HTTPS from GitHub, as 0.6's were. To have them signed as well,
make a key with `nsh keygen keys/update`, keep `update.secret` out of the repository (a CI secret), put
`update.pub`'s text in `nsh.json` as `"updater": { "publicKey": ... }` and pass `--key` to `nsh update-manifest`. Once a
release has the key, every later manifest must be signed with it.
