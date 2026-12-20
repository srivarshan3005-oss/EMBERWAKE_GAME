<#
EMBERWAKE: build an offline npm cache so Claude's sandbox can run the OFFICIAL tests without internet.

Why: Claude's sandbox cannot reach registry.npmjs.org. This script downloads every package listed in the
UNCHANGED lockfiles on YOUR machine (Linux builds of native packages, because the sandbox is Linux x64),
and packs them into EMBERWAKE_NPM_CACHE.zip. Upload that ZIP to the chat.

It works on temporary copies of package.json / package-lock.json only. It does not modify your project,
does not create node_modules in it, and does not touch the lockfiles.

Usage (PowerShell 5.1 / 7, any folder; paths with spaces are fine):
    powershell -NoProfile -ExecutionPolicy Bypass -File ".\make-offline-npm-cache.ps1" -ProjectDir "C:\path\to\emberwake"
Requires Node ^22.22.2 or >=24.15.0 and npm >=10 (the project's engines).
#>
param([string]$ProjectDir)

$ErrorActionPreference = 'Continue'
if (-not $ProjectDir) { $ProjectDir = (Get-Location).ProviderPath }
$ProjectDir = (Resolve-Path -LiteralPath $ProjectDir).ProviderPath.TrimEnd('\')
if (-not (Test-Path -LiteralPath (Join-Path $ProjectDir 'package-lock.json'))) { Write-Host 'package-lock.json not found in the project folder.' -ForegroundColor Red; exit 2 }

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$work  = Join-Path $env:TEMP ('emberwake-cache-' + $stamp)
$cache = Join-Path $work 'npm-cache'
$logf  = Join-Path $work 'make-cache.log'
New-Item -ItemType Directory -Force -Path $cache | Out-Null
$zip = Join-Path (Split-Path -Parent $ProjectDir) 'EMBERWAKE_NPM_CACHE.zip'

function Log([string]$m) { Write-Host $m; Add-Content -LiteralPath $logf -Value $m }
Log ('Node: ' + (& cmd.exe /d /c 'node --version 2>&1' | Out-String).Trim())
Log ('npm : ' + (& cmd.exe /d /c 'npm --version 2>&1' | Out-String).Trim())

$targets = @(@{ name = 'root'; src = $ProjectDir }, @{ name = 'server'; src = (Join-Path $ProjectDir 'server') })
$failed = 0
foreach ($t in $targets) {
    $lock = Join-Path $t.src 'package-lock.json'
    if (-not (Test-Path -LiteralPath $lock)) { Log ('[' + $t.name + '] no package-lock.json, skipped'); continue }
    $tmp = Join-Path $work ('proj-' + $t.name)
    New-Item -ItemType Directory -Force -Path $tmp | Out-Null
    Copy-Item -LiteralPath (Join-Path $t.src 'package.json') -Destination $tmp
    Copy-Item -LiteralPath $lock -Destination $tmp
    Log ('[' + $t.name + '] npm ci into temp copy, filling cache (linux x64 glibc native packages) ...')
    $bat = Join-Path $work ('ci-' + $t.name + '.cmd')
    $lines = @('@echo off', ('cd /d "' + ($tmp -replace '%', '%%') + '"'),
        ('call npm ci --ignore-scripts --no-audit --no-fund --cache "' + ($cache -replace '%', '%%') + '" --os=linux --cpu=x64 --libc=glibc >> "' + ($logf -replace '%', '%%') + '" 2>&1'),
        'exit /b %ERRORLEVEL%')
    [System.IO.File]::WriteAllText($bat, (($lines -join "`r`n") + "`r`n"), [System.Text.Encoding]::ASCII)
    $p = Start-Process -FilePath $env:ComSpec -ArgumentList ('/d /s /c ""' + $bat + '""') -WindowStyle Hidden -PassThru -Wait
    Log ('[' + $t.name + '] npm ci exit code: ' + $p.ExitCode)
    if ($p.ExitCode -ne 0) { $failed++ }
}

# Sanity check: the cache must contain the Linux native packages the build needs.
$idx = Get-ChildItem -LiteralPath (Join-Path $cache '_cacache') -Recurse -File -ErrorAction SilentlyContinue | Select-String -Pattern 'linux-x64' -List -ErrorAction SilentlyContinue
$hasLinux = $null -ne $idx
Log ('Linux native packages present in cache: ' + $hasLinux)

if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
try { Compress-Archive -LiteralPath $cache -DestinationPath $zip -Force -ErrorAction Stop }
catch { Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::CreateFromDirectory($cache, $zip) }
$size = [math]::Round((Get-Item -LiteralPath $zip).Length / 1MB, 1)
$hash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash
Log ('ZIP: ' + $zip + '  (' + $size + ' MB)')
Log ('SHA-256: ' + $hash)
Copy-Item -LiteralPath $logf -Destination (Join-Path (Split-Path -Parent $zip) 'EMBERWAKE_NPM_CACHE.log') -Force
if ($failed -gt 0 -or -not $hasLinux) { Write-Host 'WARNING: the cache may be incomplete. Upload EMBERWAKE_NPM_CACHE.log together with the ZIP.' -ForegroundColor Yellow }
else { Write-Host 'Done. Upload EMBERWAKE_NPM_CACHE.zip (and the .log) to the Claude chat.' -ForegroundColor Green }
