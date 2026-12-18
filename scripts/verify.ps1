$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Node.js is required.' }
$nodeVersion = [version](node -p 'process.versions.node')
if (-not ((($nodeVersion.Major -eq 22) -and ($nodeVersion -ge [version]'22.22.2')) -or ($nodeVersion -ge [version]'24.15.0'))) {
    throw "EMBERWAKE requires Node.js 22.22.2+ or 24.15.0+. Detected $(node --version)."
}
if (-not (Test-Path 'node_modules/vite/bin/vite.js') -or -not (Test-Path 'node_modules/three/build/three.module.js') -or -not (Test-Path 'node_modules/vitest/vitest.mjs')) {
    Write-Host 'Installing project dependencies...' -ForegroundColor Cyan
    npm ci
    if ($LASTEXITCODE -ne 0) { throw 'npm ci failed. Check internet access.' }
}
npm run verify:all
if ($LASTEXITCODE -ne 0) { throw 'Verification failed. Read the first reported error above.' }
Write-Host 'All configured verification commands passed.' -ForegroundColor Green
