# Builds a Windows release into -Out: the installer, the portable zip the app also updates from, and the update manifest.
# See docs/release.md. In GitHub Actions it also writes the files to the step's outputs.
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
$setup = Join-Path $out "ree-pak-tool-$version-setup.exe"
$builtSetup = Join-Path $staging 'REE Pak Tool-setup.exe'
if (Test-Path $builtSetup) { Move-Item $builtSetup $setup }
elseif ($env:GITHUB_ACTIONS) { throw 'no installer: Inno Setup 6 is not installed' }
else { Write-Warning 'no installer: Inno Setup 6 is not installed'; $setup = $null }

# What changed: this version's section of CHANGELOG.md.
$notes = Join-Path $out 'notes.md'
$changelog = Get-Content -Raw CHANGELOG.md
$section = [regex]::Match($changelog, '(?ms)^## ' + [regex]::Escape($tag) + '\s*$(.*?)(?=^## |\z)')
$body = if ($section.Success) { $section.Groups[1].Value.Trim() } else { $tag }
[IO.File]::WriteAllText($notes, "$body`n")

Invoke-Checked {
    nsh update-manifest $app --notes $notes -o $out `
        --base-url "https://github.com/eigeen/ree-pak-gui/releases/download/$tag"
}

Remove-Item -Recurse -Force $staging

$files = @($setup, $app, (Join-Path $out 'latest.json')) | Where-Object { $_ }
Write-Host "eigeen/ree-pak-gui $tag`n  $($files -join "`n  ")"
if ($env:GITHUB_OUTPUT) {
    @("version=$version", 'files<<FILES') + $files + 'FILES' | Out-File -FilePath $env:GITHUB_OUTPUT -Encoding utf8 -Append
}
