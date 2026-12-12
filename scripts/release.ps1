# Builds a Windows release into -Out: the app (installer and portable zip), its update manifest, and the bridge that
# moves users of the single-file app (0.6 and before) to it. Prints which files go to which release; see
# docs/release.md. In GitHub Actions it also writes them to the step's outputs.
param([string]$Out = 'dist')

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

function Invoke-Checked {
    param([scriptblock]$Command)
    & $Command
    if ($LASTEXITCODE -ne 0) { throw "failed ($LASTEXITCODE): $Command" }
}

$version = (Get-Content -Raw nsh.json | ConvertFrom-Json).version
$tag = "v$version"
if ($env:GITHUB_REF_NAME -like 'v*' -and $env:GITHUB_REF_NAME -ne $tag) {
    throw "the tag $env:GITHUB_REF_NAME is not nsh.json's version $version"
}

if (Test-Path $Out) { Remove-Item -Recurse -Force $Out }
$out = (New-Item -ItemType Directory $Out).FullName
$staging = Join-Path $out 'staging'

Invoke-Checked { nsh package --target windows -o $staging }

# nsh update-manifest reads the platform from `<name>-<version>-<os>-<arch>.<ext>`.
$app = Join-Path $out "ree-pak-tool-$version-windows-x86_64.zip"
Move-Item (Join-Path $staging 'REE Pak Tool.zip') $app
# Copies for the main repository under names the 0.5 updater does not take for itself (it takes the first asset
# naming `windows` and `x86_64`).
$portable = Join-Path $out "ree-pak-tool-$version-portable.zip"
Copy-Item $app $portable
$setup = Join-Path $out "ree-pak-tool-$version-setup.exe"
$builtSetup = Join-Path $staging 'REE Pak Tool-setup.exe'
if (Test-Path $builtSetup) { Move-Item $builtSetup $setup } else { Write-Warning 'no installer: Inno Setup 6 is not installed'; $setup = $null }

# What changed: this version's section of CHANGELOG.md.
$notes = Join-Path $out 'notes.md'
$changelog = Get-Content -Raw CHANGELOG.md
$section = [regex]::Match($changelog, '(?ms)^## ' + [regex]::Escape($tag) + '\s*$(.*?)(?=^## |\z)')
$body = if ($section.Success) { $section.Groups[1].Value.Trim() } else { $tag }
[IO.File]::WriteAllText($notes, "$body`n")

Invoke-Checked {
    nsh update-manifest $app --notes $notes -o $out `
        --base-url "https://github.com/eigeen/ree-pak-gui-update/releases/download/$tag"
}

# The bridge carries the app it unpacks.
$env:REE_PAK_APP_ZIP = $app
Invoke-Checked { cargo build --release --manifest-path crates/legacy-bridge/Cargo.toml }
$targetDir = if ($env:CARGO_TARGET_DIR) { $env:CARGO_TARGET_DIR } else { 'crates/legacy-bridge/target' }
$bridgeExe = Join-Path $targetDir 'release/ree-pak-gui.exe'
# 0.5 replaces its executable with the first asset of the main repository's latest release naming `windows` and
# `x86_64`.
$bridgeFor05 = Join-Path $out "ree-pak-gui-$tag-windows-x86_64.exe"
Copy-Item $bridgeExe $bridgeFor05
# 0.6 takes the update repository's asset naming its target triple and unpacks `ree-pak-gui.exe` from it.
$bridgeFor06 = Join-Path $out "ree-pak-gui-$tag-x86_64-pc-windows-msvc.zip"
$bridgeStaging = Join-Path $staging 'bridge'
New-Item -ItemType Directory $bridgeStaging | Out-Null
Copy-Item $bridgeExe (Join-Path $bridgeStaging 'ree-pak-gui.exe')
Compress-Archive -Path (Join-Path $bridgeStaging 'ree-pak-gui.exe') -DestinationPath $bridgeFor06

Remove-Item -Recurse -Force $staging

$mainFiles = @($setup, $portable, $bridgeFor05) | Where-Object { $_ }
$updateFiles = @($app, (Join-Path $out 'latest.json'), $bridgeFor06) + @(Get-ChildItem $out -Filter 'notes.*.md' | ForEach-Object FullName)
Write-Host "eigeen/ree-pak-gui $tag`n  $($mainFiles -join "`n  ")"
Write-Host "eigeen/ree-pak-gui-update $tag`n  $($updateFiles -join "`n  ")"

if ($env:GITHUB_OUTPUT) {
    $lines = @("version=$version", 'main_files<<FILES') + $mainFiles + @('FILES', 'update_files<<FILES') + $updateFiles + @('FILES')
    $lines | Out-File -FilePath $env:GITHUB_OUTPUT -Encoding utf8 -Append
}
