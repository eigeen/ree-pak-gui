# Builds 0.6.1, the last release of eigeen/ree-pak-gui-update: the bridge from the single-file app to the packaged one.
# -App is the released zip it carries (ree-pak-tool-<version>-windows-x86_64-portable.zip). See docs/release.md.
param([Parameter(Mandatory)][string]$App, [string]$Out = 'dist-bridge')

$ErrorActionPreference = 'Stop'
$env:REE_PAK_APP_ZIP = (Resolve-Path $App).Path
Set-Location (Split-Path -Parent $PSScriptRoot)
$staging = (New-Item -ItemType Directory -Force (Join-Path $Out 'staging')).FullName

$exe = cargo build --release --manifest-path crates/legacy-bridge/Cargo.toml --message-format json |
    ConvertFrom-Json | Where-Object executable | Select-Object -Last 1 -ExpandProperty executable
if ($LASTEXITCODE -ne 0) { throw "cargo failed ($LASTEXITCODE)" }
# 0.6.0 unpacks its own program name: `ree-pak-gui.exe`, or `ree-pak-rs.exe` in the build 0.4 updates to.
foreach ($name in 'ree-pak-gui.exe', 'ree-pak-rs.exe') { Copy-Item $exe (Join-Path $staging $name) }
$zip = Join-Path $Out 'ree-pak-gui-v0.6.1-x86_64-pc-windows-msvc.zip'
Compress-Archive -Force -Path (Join-Path $staging '*.exe') -DestinationPath $zip
Remove-Item -Recurse -Force $staging
Write-Host "eigeen/ree-pak-gui-update v0.6.1, with the notes of crates/legacy-bridge/RELEASE.md`n  $zip"
