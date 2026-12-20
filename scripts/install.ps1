# Installs the latest agent-pulse CLI release into ~/.agent-pulse/bin (Windows).
# Usage: irm https://raw.githubusercontent.com/yigityildiz0/obsidian-agent-pulse/main/scripts/install.ps1 | iex
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$repo = 'yigityildiz0/obsidian-agent-pulse'
$headers = @{ 'User-Agent' = 'agent-pulse-installer'; 'Accept' = 'application/vnd.github+json' }

$arch = try { [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString() } catch { $env:PROCESSOR_ARCHITECTURE }
switch -Regex ($arch) {
    '^(X64|AMD64)$' { $cpu = 'x86_64' }
    '^(Arm64|ARM64)$' { $cpu = 'aarch64' }
    default { throw "Unsupported architecture: $arch" }
}
$asset = "agent-pulse-$cpu-pc-windows-msvc.zip"

$releases = Invoke-RestMethod -Uri "https://api.github.com/repos/$repo/releases?per_page=50" -Headers $headers
$release = $releases | Where-Object { $_.tag_name -like 'cli-v*' -and -not $_.draft -and -not $_.prerelease } | Select-Object -First 1
if (-not $release) { throw "No cli-v* release found in $repo" }
$zipUrl = ($release.assets | Where-Object name -eq $asset).browser_download_url
$sumUrl = ($release.assets | Where-Object name -eq 'SHA256SUMS').browser_download_url
if (-not $zipUrl -or -not $sumUrl) { throw "Release $($release.tag_name) has no $asset or SHA256SUMS" }

$tmp = Join-Path ([System.IO.Path]::GetTempPath()) ("agent-pulse-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $tmp | Out-Null
try {
    $zip = Join-Path $tmp $asset
    Invoke-WebRequest -Uri $zipUrl -OutFile $zip -Headers $headers -UseBasicParsing
    $sums = (Invoke-WebRequest -Uri $sumUrl -Headers $headers -UseBasicParsing).Content
    if ($sums -is [byte[]]) { $sums = [System.Text.Encoding]::UTF8.GetString($sums) }
    $line = ($sums -split "`n") | Where-Object { $_ -match "^\s*([0-9a-fA-F]{64})\s+\*?$([regex]::Escape($asset))\s*$" } | Select-Object -First 1
    if (-not $line) { throw "No checksum for $asset in SHA256SUMS" }
    $expected = ([regex]::Match($line, '[0-9a-fA-F]{64}')).Value.ToLowerInvariant()
    $actual = (Get-FileHash -Algorithm SHA256 -Path $zip).Hash.ToLowerInvariant()
    if ($expected -ne $actual) { throw "Checksum mismatch for $asset (expected $expected, got $actual)" }

    Expand-Archive -Path $zip -DestinationPath (Join-Path $tmp 'x') -Force
    $bin = Join-Path $HOME '.agent-pulse\bin'
    New-Item -ItemType Directory -Path $bin -Force | Out-Null
    Copy-Item -Path (Join-Path $tmp 'x\agent-pulse.exe') -Destination (Join-Path $bin 'agent-pulse.exe') -Force
} finally {
    Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}

Write-Host "Installed agent-pulse $($release.tag_name -replace '^cli-v','') to $bin (SHA-256 verified)"
$userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
if (-not (($userPath -split ';') -contains $bin)) {
    Write-Host ""
    Write-Host "Add it to PATH (current user), then open a new terminal:"
    Write-Host "  [Environment]::SetEnvironmentVariable('Path', [Environment]::GetEnvironmentVariable('Path','User') + ';$bin', 'User')"
}
Write-Host ""
Write-Host "Next step:"
Write-Host '  agent-pulse register "<vault>"'
