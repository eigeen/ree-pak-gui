# Releasing

## Steps

1. Raise `version` (and `build`) in `nsh.json` and add its section to `CHANGELOG.md`; the release notes are that section.
2. Push the tag `v<version>`. CI checks, tests and runs `scripts/release.ps1`, then drafts the releases below.
3. Look over both drafts and publish them. An update is offered only once its release is published: the app reads
   `releases/latest/download/latest.json` of the update repository, which skips drafts.

`scripts/release.ps1` runs the same way on a Windows machine with nsh, Rust and Inno Setup 6, and prints which file goes
to which release.

## Where the files go

| Release | Files | For |
| --- | --- | --- |
| `eigeen/ree-pak-gui-update` | `ree-pak-tool-<v>-windows-x86_64.zip`, `latest.json` | The app's own updates (`nsh.json` `"updater"`) |
| | `ree-pak-gui-v<v>-x86_64-pc-windows-msvc.zip` | 0.6, whose updater reads this repository |
| `eigeen/ree-pak-gui` | `ree-pak-tool-<v>-setup.exe`, `ree-pak-tool-<v>-portable.zip` | Downloads by hand |
| | `ree-pak-gui-v<v>-windows-x86_64.exe` | 0.5, whose updater reads this repository |

CI uploads the update repository's draft itself when the secret `UPDATE_REPO_TOKEN` holds a token that can write its
releases; otherwise upload those files by hand from the build's artifact.

The main repository's release holds no other file naming both `windows` and `x86_64`: 0.5 takes the first such asset
as its new executable.

## Moving users of the single-file app

Up to 0.6 the app was one executable that replaced itself. The packaged app is a folder, so their updaters get the
bridge (`crates/legacy-bridge`) instead: an executable named `ree-pak-gui.exe` that carries the packaged app. On its
first run it unpacks `REE Pak Tool\` beside itself and starts it; afterwards it only starts it, so the user's shortcut
keeps working while the packaged app updates itself in its folder.

- 0.6 checks the update repository's releases for an asset naming its target triple.
- 0.5 checks the main repository's releases for an asset naming `windows` and `x86_64`.
- 0.4 and before read `update.json` in the update repository's `main` branch: point it at the main repository's
  latest release, where they download by hand.

The bridge is needed in one release only: an old version that finds it moves to that release's app, which then
updates itself. Each later release may leave it out.

Settings of the old app (`ree-pak-tools\` beside its executable) are not carried over: its language and theme were the
only ones the new app has, and both default to the system's.

## Signing updates

Updates are checked against the release's hashes over HTTPS from GitHub, as 0.6's were. To have them signed as well,
make a key with `nsh keygen keys/update`, keep `update.secret` out of the repository (a CI secret), put
`update.pub`'s text in `nsh.json` as `"updater": { "publicKey": ... }` and pass `--key` to `nsh update-manifest`. Once a
release has the key, every later manifest must be signed with it.
