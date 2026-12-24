# REE Pak Tool

Browse, preview, export and repack the pak files of RE Engine games, on Windows.

![Browsing a game's files with a model preview](docs/img/browse.webp)

## Download

Get the latest version from [Releases](https://github.com/eigeen/ree-pak-gui/releases):

- `ree-pak-tool-<version>-windows-x86_64-setup.exe` installs it for the current user.
- `ree-pak-tool-<version>-windows-x86_64-portable.zip` runs from any folder.

Both update themselves.

Windows 10 1809 or later. For Linux and macOS, use [0.6](https://github.com/eigeen/ree-pak-gui/releases/tag/v0.6.0).

## Features

- Opens a game folder or pak files, recognizes the game and applies its file name list.
- Filters and searches by name or path, or in the contents of all files.
- Previews textures, models with animations, sound banks, text messages and materials.
- Shows scenes, prefabs and user data with their type, field and enum names, or as tables.
- Exports textures as DDS or PNG, models as glTF or FBX, and objects as JSON.
- Packs folders and paks into a new pak.

![A list of objects as a table](docs/img/table.webp)

See the [changelog](CHANGELOG.md) ([中文](CHANGELOG.zh-CN.md)) for what each version brings.

## Building

Install [Rust](https://rustup.rs) and [nsh](https://github.com/longbridge/nsh), its CLI built from the revision `ext/ree-native/Cargo.toml` names:

```sh
cargo install --locked --git https://github.com/longbridge/nsh --rev <revision> nsh-cli
nsh run
```

[docs/release.md](docs/release.md) describes how a release is made.

## Credits

Licenses of included work are in [NOTICE](NOTICE).

- [Ekey/REE.PAK.Tool](https://github.com/Ekey/REE.PAK.Tool) - The original algorithm of PAK file format by Ekey.
- [bnnm/wwiser](https://github.com/bnnm/wwiser) - Wwise Bank file format specification.
- [AsteriskAmpersand/MHWs_Tex_Chopper](https://github.com/AsteriskAmpersand/MHWs_Tex_Chopper) - Texture file format specification.
- [kagenocookie/REE-Content-Editor](https://github.com/kagenocookie/REE-Content-Editor) - More format specifications, such as mesh skeletons and weights.
- [seifhassine/REasy](https://github.com/seifhassine/REasy) - Type definitions of scenes, prefabs and user data, downloaded from its repository, and format specifications.
- [kagenocookie/RE-Engine-Lib](https://github.com/kagenocookie/RE-Engine-Lib) - Object (RSZ) format specification.
- [NSACloud/RE-Asset-Library](https://github.com/NSACloud/RE-Asset-Library) - Which folders hold which category of files, per game.
