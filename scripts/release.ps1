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
$setup = Join-Path $out "ree-pak-tool-$version-windows-x86_64-setup.exe"
$builtSetup = Join-Path $staging 'REE Pak Tool-setup.exe'
if (Test-Path $builtSetup) { Move-Item $builtSetup $setup }
elseif ($env:GITHUB_ACTIONS) { throw 'no installer: Inno Setup 6 is not installed' }
else { Write-Warning 'no installer: Inno Setup 6 is not installed'; $setup = $null }

# What changed, in each language: this version's section of its changelog. The release's page has both.
function Get-Notes([string]$Changelog, [string]$File) {
    $section = [regex]::Match((Get-Content -Raw $Changelog), '(?ms)^## ' + [regex]::Escape($tag) + '\s*$(.*?)(?=^## |\z)')
    if (-not $section.Success) { throw "$Changelog has no section $tag" }
    $text = $section.Groups[1].Value.Trim()
    $path = Join-Path $out $File
    [IO.File]::WriteAllText($path, "$text`n")
    $path
}
$en = Get-Notes CHANGELOG.md 'notes.md'
$zh = Get-Notes CHANGELOG.zh-CN.md 'notes-zh.md'
[IO.File]::WriteAllText((Join-Path $out 'release.md'), "$([IO.File]::ReadAllText($zh))`n---`n`n$([IO.File]::ReadAllText($en))")

Invoke-Checked {
    nsh update-manifest $app --notes $en --notes "zh=$zh" -o $out `
        --base-url "https://github.com/eigeen/ree-pak-gui/releases/download/$tag"
}

# Published under a name that says what it is; the manifest follows.
$portable = Join-Path $out "ree-pak-tool-$version-windows-x86_64-portable.zip"
Move-Item $app $portable
$manifest = Join-Path $out 'latest.json'
[IO.File]::WriteAllText($manifest, [IO.File]::ReadAllText($manifest).Replace((Split-Path -Leaf $app), (Split-Path -Leaf $portable)))

Remove-Item -Recurse -Force $staging

$files = @($setup, $portable, $manifest, (Join-Path $out 'notes.zh.md')) | Where-Object { $_ }
Write-Host "eigeen/ree-pak-gui $tag`n  $($files -join "`n  ")"
if ($env:GITHUB_OUTPUT) {
    @("version=$version", 'files<<FILES') + $files + 'FILES' | Out-File -FilePath $env:GITHUB_OUTPUT -Encoding utf8 -Append
}
