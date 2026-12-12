param(
    [string]$Repository = 'https://github.com/srivarshan3005-oss/EMBERWAKE_GAME.git'
)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { throw 'Git for Windows is required. Install it from https://git-scm.com/download/win.' }
if (-not (Test-Path 'package.json') -or -not (Test-Path 'src/main.ts')) { throw 'Run this script from the extracted EMBERWAKE project folder.' }

# GitHub Pages requires a repository that already exists and is public. Check before staging files.
try {
    $uri = [Uri]$Repository
    if ($uri.Host -ne 'github.com') { throw 'Only github.com repository URLs are supported by this publisher.' }
    $repoPath = $uri.AbsolutePath.Trim('/').Replace('.git', '')
    if ($repoPath.Split('/').Count -ne 2) { throw 'Repository must be a URL like https://github.com/OWNER/REPOSITORY.git.' }
    $repoInfo = Invoke-RestMethod -Uri ("https://api.github.com/repos/$repoPath") -Headers @{ 'User-Agent' = 'EMBERWAKE-Publisher'; 'Accept' = 'application/vnd.github+json' } -Method Get
    if ($repoInfo.private) { throw 'The target repository is private. Make it public to use free public GitHub Pages.' }
} catch {
    throw ("GitHub repository preflight failed. Create the public repository first, confirm its URL and visibility, then rerun. Details: {0}" -f $_.Exception.Message)
}

if (-not (Test-Path '.git')) {
    git init -b main
    if ($LASTEXITCODE -ne 0) { throw 'git init failed.' }
}
$origin = git remote get-url origin 2>$null
if ($LASTEXITCODE -eq 0 -and $origin) {
    git remote set-url origin $Repository
} else {
    git remote add origin $Repository
}
if ($LASTEXITCODE -ne 0) { throw 'Could not configure the GitHub origin.' }

git add -A
if ($LASTEXITCODE -ne 0) { throw 'git add failed.' }
$status = git status --porcelain
if ($status) {
    git commit -m 'Release EMBERWAKE Frontier Edition'
    if ($LASTEXITCODE -ne 0) { throw 'git commit failed. Configure your Git name/email and rerun.' }
} else {
    Write-Host 'Working tree already clean; no new commit is needed.' -ForegroundColor Yellow
}
git branch -M main
git push -u origin main
if ($LASTEXITCODE -ne 0) { throw 'Push failed. Confirm the public GitHub repository exists and GitHub authentication is complete.' }
Write-Host 'Source pushed. GitHub Actions will now run tests and the Pages deployment workflow.' -ForegroundColor Green
Write-Host 'After the deploy workflow succeeds, your shareable game link is:' -ForegroundColor Cyan
Write-Host 'https://srivarshan3005-oss.github.io/EMBERWAKE_GAME/' -ForegroundColor Cyan
