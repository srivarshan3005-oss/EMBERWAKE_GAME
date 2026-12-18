$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw 'Node.js is required. Install Node.js 22.22.2+ or 24.15.0+ from https://nodejs.org/.'
}
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
    throw 'npm was not found. Reinstall Node.js with npm included.'
}

$nodeVersion = [version](node -p 'process.versions.node')
$nodeSupported = (($nodeVersion.Major -eq 22) -and ($nodeVersion -ge [version]'22.22.2')) -or
    ($nodeVersion -ge [version]'24.15.0')
if (-not $nodeSupported) {
    throw "EMBERWAKE's locked test dependencies require Node 22.22.2+ or 24.15.0+. Detected $(node --version). Install Node.js 22.22.2+ or Node.js 24.15.0+."
}

# A partially created node_modules folder is not enough; check the actual runtime packages.
if (-not (Test-Path 'node_modules/vite/bin/vite.js') -or -not (Test-Path 'node_modules/three/build/three.module.js')) {
    Write-Host 'Installing project dependencies (free npm packages; internet is required for first install)...' -ForegroundColor Cyan
    npm ci
    if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed. Check your internet connection, then rerun .\scripts\run.ps1.' }
}

Write-Host 'Starting EMBERWAKE locally. Press Ctrl+C to stop.' -ForegroundColor Green
Write-Host 'Vite prints the exact local address. Open the URL ending in /EMBERWAKE_GAME/ if shown.' -ForegroundColor Cyan
npm run dev -- --host 127.0.0.1
if ($LASTEXITCODE -ne 0) { throw "Vite exited with code $LASTEXITCODE." }
