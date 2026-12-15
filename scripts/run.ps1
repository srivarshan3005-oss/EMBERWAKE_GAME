$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw 'Node.js is required. Install Node.js 22 LTS or newer from https://nodejs.org/.'
}
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
    throw 'npm was not found. Reinstall Node.js with npm included.'
}

$nodeVersion = [version](node -p 'process.versions.node')
$nodeSupported = ($nodeVersion.Major -gt 22) -or
    ($nodeVersion.Major -eq 22 -and $nodeVersion -ge [version]'22.12.0') -or
    ($nodeVersion.Major -eq 20 -and $nodeVersion -ge [version]'20.19.0')
if (-not $nodeSupported) {
    throw "Vite 8 requires Node 20.19+ or 22.12+. Detected $(node --version). Install Node.js 22 LTS or newer."
}

# A partially created node_modules folder is not enough; check the actual runtime packages.
if (-not (Test-Path 'node_modules/vite/bin/vite.js') -or -not (Test-Path 'node_modules/three/build/three.module.js')) {
    Write-Host 'Installing project dependencies (free npm packages; internet is required for first install)...' -ForegroundColor Cyan
    npm ci
    if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed. Check your internet connection, then rerun .\scripts\run.ps1.' }
}

Write-Host 'Starting EMBERWAKE locally. Press Ctrl+C to stop.' -ForegroundColor Green
Write-Host 'Vite prints the exact local address. Open the URL ending in /EMBERWAKE/ if shown.' -ForegroundColor Cyan
npm run dev -- --host 127.0.0.1
if ($LASTEXITCODE -ne 0) { throw "Vite exited with code $LASTEXITCODE." }
