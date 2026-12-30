<#
EMBERWAKE one-shot local verification.  Windows 11, PowerShell 5.1 or 7+.  ASCII-only file.

Run from anywhere (the folder may contain spaces or parentheses):
    powershell -NoProfile -ExecutionPolicy Bypass -File "C:\path with spaces\emberwake\verify-local.ps1"
The script looks for package.json next to itself first, then in the current folder.

Options:
    -SkipE2E       do not run the Playwright browser suites (they are reported as SKIPPED)
    -ProjectDir    explicit project folder

What it does NOT do:
    * it never edits, deletes or overwrites project files (no npm install --save, no lockfile writes);
    * logs are written OUTSIDE the project, to <parent of project>\EMBERWAKE_VERIFY\<timestamp>\
      (falls back to %TEMP%\EMBERWAKE_VERIFY if the parent is not writable);
    * it only creates node_modules\ (npm ci), dist\ (build) and build/test caches inside the project.
A SHA-256 manifest of the project source before and after the run is written to the logs as proof.

Every step runs independently. A step is PASS (exit code 0), FAIL (non-zero exit code or timeout)
or SKIPPED (not run, with the reason recorded; there is no exit code for a step that never ran).
The logs ZIP is always created, even if Node is wrong, npm ci fails, or a test crashes.
#>
param(
    [switch]$SkipE2E,
    [string]$ProjectDir
)

$ErrorActionPreference = 'Continue'
$script:Results   = New-Object System.Collections.ArrayList
$script:LogDir    = $null
$script:StartTime = Get-Date
$script:ProjectDirResolved = $null

# ----------------------------------------------------------------- helpers
function Escape-Bat([string]$s) { return ($s -replace '%', '%%') }

function Add-Result {
    param([string]$Id, [string]$Title, [string]$Status, $ExitCode, [double]$Seconds, [string]$Note, [string]$Command)
    [void]$script:Results.Add([pscustomobject]@{
        id = $Id; title = $Title; status = $Status; exitCode = $ExitCode
        seconds = [math]::Round($Seconds, 1); note = $Note; command = $Command
    })
}

function Skip-Step {
    param([string]$Id, [string]$Title, [string]$Reason, [string]$Command)
    Write-Host ("[{0}] {1}: SKIPPED ({2})" -f $Id, $Title, $Reason) -ForegroundColor Yellow
    Add-Result -Id $Id -Title $Title -Status 'SKIPPED' -ExitCode $null -Seconds 0 -Note $Reason -Command $Command
}

function Invoke-Step {
    param(
        [string]$Id,
        [string]$Title,
        [string[]]$Lines,          # cmd.exe lines; use "call npm ..." for npm/npx
        [int]$TimeoutMin = 30
    )
    $log = Join-Path $script:LogDir ($Id + '.log')
    $bat = Join-Path $script:LogDir ($Id + '.cmd')
    $cmdText = ($Lines -join '  &&  ')
    Write-Host ("[{0}] {1} ..." -f $Id, $Title) -ForegroundColor Cyan

    Set-Content -LiteralPath $log -Value @(
        ('STEP:    ' + $Id + ' - ' + $Title),
        ('COMMAND: ' + $cmdText),
        ('STARTED: ' + (Get-Date -Format o)),
        '----------------------------------------------------------------'
    ) -Encoding UTF8

    $body = New-Object System.Collections.ArrayList
    [void]$body.Add('@echo off')
    [void]$body.Add('setlocal')
    [void]$body.Add('set NO_UPDATE_NOTIFIER=1')
    [void]$body.Add('set NPM_CONFIG_FUND=false')
    [void]$body.Add('cd /d "' + (Escape-Bat $script:ProjectDirResolved) + '"')
    [void]$body.Add('if errorlevel 1 exit /b 9')
    foreach ($l in $Lines) {
        [void]$body.Add($l + ' >> "' + (Escape-Bat $log) + '" 2>&1')
        [void]$body.Add('if not "%ERRORLEVEL%"=="0" exit /b %ERRORLEVEL%')
    }
    [void]$body.Add('exit /b 0')
    $text = ($body -join "`r`n") + "`r`n"
    try {
        $enc = [System.Text.Encoding]::GetEncoding([System.Globalization.CultureInfo]::CurrentCulture.TextInfo.OEMCodePage)
    } catch { $enc = [System.Text.Encoding]::ASCII }
    [System.IO.File]::WriteAllText($bat, $text, $enc)

    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $code = $null
    $note = ''
    try {
        # cmd /d /s /c ""path"" : /s strips only the outer pair of quotes, so paths with spaces or () work.
        $argLine = '/d /s /c ""' + $bat + '""'
        $p = Start-Process -FilePath $env:ComSpec -ArgumentList $argLine -WorkingDirectory $script:ProjectDirResolved -WindowStyle Hidden -PassThru
        $null = $p.Handle   # keep the handle so ExitCode is readable
        if (-not $p.WaitForExit($TimeoutMin * 60 * 1000)) {
            & taskkill.exe /PID $p.Id /T /F *> $null
            $code = -999
            $note = "TIMEOUT after $TimeoutMin minutes; process tree killed"
            Add-Content -LiteralPath $log -Value $note -Encoding UTF8
        } else {
            $p.WaitForExit()
            $code = $p.ExitCode
        }
    } catch {
        $code = -998
        $note = 'Could not launch step: ' + $_.Exception.Message
        Add-Content -LiteralPath $log -Value $note -Encoding UTF8
    }
    $sw.Stop()
    Add-Content -LiteralPath $log -Value ('----------------------------------------------------------------' + "`r`n" + 'EXIT CODE: ' + $code + "`r`n" + 'FINISHED: ' + (Get-Date -Format o)) -Encoding UTF8

    if ($code -eq 0) { $status = 'PASS'; $color = 'Green' } else { $status = 'FAIL'; $color = 'Red' }
    Write-Host ("    {0}  exit={1}  {2:n1}s" -f $status, $code, $sw.Elapsed.TotalSeconds) -ForegroundColor $color
    Add-Result -Id $Id -Title $Title -Status $status -ExitCode $code -Seconds $sw.Elapsed.TotalSeconds -Note $note -Command $cmdText
    return $code
}

# True/False/$null(unparsable) : does version $v satisfy an npm "engines" range such as
# "^22.22.2 || >=24.15.0" or ">=10.0.0"
function Test-EngineRange([string]$VersionText, [string]$Range) {
    $clean = ($VersionText.Trim().TrimStart('v')) -replace '[-+].*$', ''
    try { $v = [version]$clean } catch { return $null }
    $anyAlt = $false
    foreach ($alt in ($Range -split '\|\|')) {
        $altOk = $true
        $tokens = @($alt.Trim() -split '\s+' | Where-Object { $_ -ne '' })
        if ($tokens.Count -eq 0) { return $null }
        foreach ($tok in $tokens) {
            if ($tok -match '^\^(\d+)\.(\d+)\.(\d+)$') {
                if ([int]$Matches[1] -eq 0) { return $null }
                $lo = [version]('{0}.{1}.{2}' -f $Matches[1], $Matches[2], $Matches[3])
                $hi = [version]('{0}.0.0' -f ([int]$Matches[1] + 1))
                if (-not (($v -ge $lo) -and ($v -lt $hi))) { $altOk = $false }
            }
            elseif ($tok -match '^>=(\d+)(?:\.(\d+))?(?:\.(\d+))?$') {
                $mi = 0; $pa = 0
                if ($Matches[2]) { $mi = [int]$Matches[2] }
                if ($Matches[3]) { $pa = [int]$Matches[3] }
                $lo = [version]('{0}.{1}.{2}' -f $Matches[1], $mi, $pa)
                if (-not ($v -ge $lo)) { $altOk = $false }
            }
            else { return $null }
        }
        if ($altOk) { $anyAlt = $true }
    }
    return $anyAlt
}

function Get-FileList([string]$Dir, [string]$Root, [System.Collections.ArrayList]$Out) {
    $skip = @('node_modules', '.git', 'dist', '.vitest', 'coverage', 'test-results', 'playwright-report', 'verify-logs')
    foreach ($item in (Get-ChildItem -LiteralPath $Dir -Force -ErrorAction SilentlyContinue)) {
        if ($item.PSIsContainer) {
            if ($skip -contains $item.Name) { continue }
            Get-FileList $item.FullName $Root $Out
        } else {
            [void]$Out.Add($item)
        }
    }
}

function Get-SourceManifest([string]$Root) {
    $files = New-Object System.Collections.ArrayList
    Get-FileList $Root $Root $files
    $map = @{}
    foreach ($f in $files) {
        $rel = $f.FullName.Substring($Root.Length).TrimStart('\')
        try { $map[$rel] = (Get-FileHash -LiteralPath $f.FullName -Algorithm SHA256).Hash }
        catch { $map[$rel] = 'UNREADABLE' }
    }
    return $map
}

function Save-Manifest($Map, [string]$Path) {
    $lines = $Map.GetEnumerator() | Sort-Object Key | ForEach-Object { $_.Value + '  ' + $_.Key }
    Set-Content -LiteralPath $Path -Value $lines -Encoding UTF8
}

function Get-Sha([string]$Path) {
    if (Test-Path -LiteralPath $Path) { return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash }
    return 'MISSING'
}

# ----------------------------------------------------------------- locate project
if (-not $ProjectDir) {
    if ($PSScriptRoot -and (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'package.json'))) { $ProjectDir = $PSScriptRoot }
    else { $ProjectDir = (Get-Location).ProviderPath }
}
try { $script:ProjectDirResolved = (Resolve-Path -LiteralPath $ProjectDir -ErrorAction Stop).ProviderPath.TrimEnd('\') }
catch { Write-Host ('Project folder not found: ' + $ProjectDir) -ForegroundColor Red; exit 2 }
if (-not (Test-Path -LiteralPath (Join-Path $script:ProjectDirResolved 'package.json'))) {
    Write-Host ('package.json not found in ' + $script:ProjectDirResolved + '. Put verify-local.ps1 in the project folder or pass -ProjectDir.') -ForegroundColor Red
    exit 2
}
$proj = $script:ProjectDirResolved

# ----------------------------------------------------------------- log folder (outside the project)
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$logRoot = $null
$parent = Split-Path -Parent $proj
foreach ($candidate in @($parent, $env:TEMP)) {
    if (-not $candidate) { continue }
    $try = Join-Path $candidate 'EMBERWAKE_VERIFY'
    try {
        New-Item -ItemType Directory -Force -Path $try -ErrorAction Stop | Out-Null
        $probe = Join-Path $try ('.w' + $stamp)
        Set-Content -LiteralPath $probe -Value 'x' -ErrorAction Stop
        Remove-Item -LiteralPath $probe -Force
        $logRoot = $try
        break
    } catch { }
}
if (-not $logRoot) { Write-Host 'Cannot create a log folder (parent folder and TEMP both unwritable).' -ForegroundColor Red; exit 2 }
$script:LogDir = Join-Path $logRoot $stamp
New-Item -ItemType Directory -Force -Path $script:LogDir | Out-Null
$zipPath = Join-Path $logRoot ('EMBERWAKE_VERIFY_LOGS_' + $stamp + '.zip')

Write-Host ('Project : ' + $proj)
Write-Host ('Logs    : ' + $script:LogDir)

$overallNote = ''
$pkgBefore = 'n/a'; $lockBefore = 'n/a'
$manifestBefore = $null

try {
    # ------------------------------------------------------------- environment
    $nodeV = (& cmd.exe /d /c 'node --version 2>&1' | Out-String).Trim()
    $npmV  = (& cmd.exe /d /c 'npm --version 2>&1' | Out-String).Trim()
    $registry = (& cmd.exe /d /c 'npm config get registry 2>&1' | Out-String).Trim()
    $gpu = ''; $ram = ''
    try { $gpu = ((Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name + ' / driver ' + $_.DriverVersion }) -join '; ') } catch { $gpu = 'unavailable' }
    try { $ram = [string][math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB, 1) } catch { $ram = 'unavailable' }
    $freeGb = 'unavailable'
    try { $drive = (Get-Item -LiteralPath $proj).PSDrive; $freeGb = [string][math]::Round($drive.Free / 1GB, 1) } catch { }
    $envLines = @(
        ('Date:          ' + (Get-Date -Format o)),
        ('OS:            ' + [Environment]::OSVersion.VersionString),
        ('PowerShell:    ' + $PSVersionTable.PSVersion),
        ('Node:          ' + $nodeV),
        ('npm:           ' + $npmV),
        ('npm registry:  ' + $registry),
        ('Project:       ' + $proj),
        ('Free disk GB:  ' + $freeGb),
        ('RAM GB:        ' + $ram),
        ('GPU:           ' + $gpu),
        ('Skip E2E:      ' + [bool]$SkipE2E)
    )
    Set-Content -LiteralPath (Join-Path $script:LogDir '00-environment.txt') -Value $envLines -Encoding UTF8
    $envLines | ForEach-Object { Write-Host $_ }

    # ------------------------------------------------------------- package.json: engines + scripts
    $pkg = $null
    try { $pkg = [System.IO.File]::ReadAllText((Join-Path $proj 'package.json')) | ConvertFrom-Json } catch { }
    $scriptNames = @()
    if ($pkg -and $pkg.scripts) { $scriptNames = @($pkg.scripts.PSObject.Properties.Name) }
    $nodeRange = ''; $npmRange = ''
    if ($pkg -and $pkg.engines) {
        if ($pkg.engines.node) { $nodeRange = [string]$pkg.engines.node }
        if ($pkg.engines.npm)  { $npmRange  = [string]$pkg.engines.npm }
    }
    $engineProblems = @()
    foreach ($pair in @(@('node', $nodeV, $nodeRange), @('npm', $npmV, $npmRange))) {
        $name = $pair[0]; $ver = $pair[1]; $rng = $pair[2]
        if (-not $rng) { $engineProblems += "$name : no engines range in package.json (not checked)"; continue }
        $ok = Test-EngineRange $ver $rng
        if ($ok -eq $true)      { Write-Host ("Engine check {0}: {1} satisfies '{2}'" -f $name, $ver, $rng) -ForegroundColor Green }
        elseif ($ok -eq $false) { $engineProblems += ("{0} {1} does NOT satisfy engines '{2}'" -f $name, $ver, $rng); Write-Host $engineProblems[-1] -ForegroundColor Red }
        else                    { Write-Host ("Engine check {0}: could not evaluate '{1}' against '{2}'; continuing" -f $name, $rng, $ver) -ForegroundColor Yellow }
    }
    if ($nodeV -notmatch '^v\d+\.\d+') { $engineProblems += ('node was not found or did not report a version (output: ' + $nodeV + '); it does NOT satisfy engines') }
    if ($npmV -notmatch '^\d+\.\d+') { $engineProblems += ('npm was not found or did not report a version (output: ' + $npmV + '); it does NOT satisfy engines') }
    $hardFail = @($engineProblems | Where-Object { $_ -match 'does NOT satisfy' })
    Set-Content -LiteralPath (Join-Path $script:LogDir '00-engine-check.txt') -Value (@("node range: $nodeRange", "npm range:  $npmRange", "node found:  $nodeV", "npm found:   $npmV") + $engineProblems) -Encoding UTF8

    # step table (id, title, npm script or $null, extra cmd lines)
    $plan = @(
        @{ id='02-integrity';  title='Project integrity check';        script='check:integrity'; lines=@('call npm run check:integrity') },
        @{ id='03-typecheck';  title='TypeScript typecheck';           script='typecheck';       lines=@('call npm run typecheck') },
        @{ id='04-lint';       title='ESLint';                         script='lint';            lines=@('call npm run lint') },
        @{ id='05-unit-tests'; title='Vitest unit + integration';      script='test';            lines=@('call npm run test') },
        @{ id='06-server-tests'; title='Signaling server tests';       script='test:server';     lines=@('call npm run test:server') },
        @{ id='07-build';      title='Production build';               script='build';           lines=@('call npm run build') }
    )

    if ($hardFail.Count -gt 0) {
        $why = 'engine mismatch: ' + ($hardFail -join '; ') + '. Install Node 22 LTS (22.22.2 or newer) and npm 10+, then rerun.'
        $overallNote = $why
        Skip-Step '01-npm-ci' 'Clean dependency install from lockfile' $why 'npm ci'
        foreach ($s in $plan) { Skip-Step $s.id $s.title $why ($s.lines -join ' && ') }
        Skip-Step '08-npm-audit' 'npm audit (production dependencies)' $why 'npm audit --omit=dev'
        Skip-Step '09-playwright-install' 'Install Playwright + Chromium (no-save)' $why 'npm install --no-save --no-package-lock playwright'
        Skip-Step '10-gameplay-e2e' 'Gameplay E2E (npm run test:gameplay)' $why 'npm run test:gameplay'
        Skip-Step '11-coop-e2e' 'Co-op E2E (npm run test:coop-e2e)' $why 'npm run test:coop-e2e'
    }
    else {
        # --------------------------------------------------------- source snapshot before
        Write-Host 'Hashing project source (before)...' -ForegroundColor DarkGray
        $pkgBefore  = Get-Sha (Join-Path $proj 'package.json')
        $lockBefore = Get-Sha (Join-Path $proj 'package-lock.json')
        $manifestBefore = Get-SourceManifest $proj
        Save-Manifest $manifestBefore (Join-Path $script:LogDir 'source-manifest-before.txt')

        # --------------------------------------------------------- 01 npm ci
        $ci = Invoke-Step -Id '01-npm-ci' -Title 'Clean dependency install from lockfile' -Lines @('call npm ci --no-audit --no-fund') -TimeoutMin 25
        if ($ci -ne 0) {
            $why = 'npm ci failed (exit ' + $ci + '); dependencies unavailable'
            $overallNote = $why
            foreach ($s in $plan) { Skip-Step $s.id $s.title $why ($s.lines -join ' && ') }
            Skip-Step '08-npm-audit' 'npm audit (production dependencies)' $why 'npm audit --omit=dev'
            Skip-Step '09-playwright-install' 'Install Playwright + Chromium (no-save)' $why 'npm install --no-save --no-package-lock playwright'
            Skip-Step '10-gameplay-e2e' 'Gameplay E2E (npm run test:gameplay)' $why 'npm run test:gameplay'
            Skip-Step '11-coop-e2e' 'Co-op E2E (npm run test:coop-e2e)' $why 'npm run test:coop-e2e'
        }
        else {
            $buildCode = $null
            foreach ($s in $plan) {
                if ($scriptNames -notcontains $s.script) {
                    Skip-Step $s.id $s.title ("package.json has no script '" + $s.script + "'") ($s.lines -join ' && ')
                    continue
                }
                $c = Invoke-Step -Id $s.id -Title $s.title -Lines $s.lines -TimeoutMin 30
                if ($s.id -eq '07-build') { $buildCode = $c }
            }
            Invoke-Step -Id '08-npm-audit' -Title 'npm audit (production dependencies; needs internet)' -Lines @('call npm audit --omit=dev') -TimeoutMin 5 | Out-Null

            if (Test-Path -LiteralPath (Join-Path $proj 'dist')) {
                $dist = Get-ChildItem -LiteralPath (Join-Path $proj 'dist') -Recurse -File | Sort-Object Length -Descending
                $sizeLines = @('dist total MB: ' + [math]::Round(($dist | Measure-Object Length -Sum).Sum / 1MB, 2)) +
                    @($dist | Select-Object -First 30 | ForEach-Object { ('{0,12:n0}  {1}' -f $_.Length, $_.FullName.Substring($proj.Length)) })
                Set-Content -LiteralPath (Join-Path $script:LogDir '07b-dist-sizes.txt') -Value $sizeLines -Encoding UTF8
            }

            # ----------------------------------------------------- browser suites
            $e2eIds = @(
                @{ id='10-gameplay-e2e'; title='Gameplay E2E (npm run test:gameplay)';  script='test:gameplay'; line='call npm run test:gameplay' },
                @{ id='11-coop-e2e';     title='Co-op E2E (npm run test:coop-e2e)';     script='test:coop-e2e'; line='call npm run test:coop-e2e' }
            )
            if ($SkipE2E) {
                Skip-Step '09-playwright-install' 'Install Playwright + Chromium (no-save)' 'skipped by -SkipE2E' 'npm install --no-save --no-package-lock playwright'
                foreach ($e in $e2eIds) { Skip-Step $e.id $e.title 'skipped by -SkipE2E' $e.line }
            }
            elseif ($buildCode -ne 0) {
                $why = 'production build did not pass; browser suites need a good build'
                Skip-Step '09-playwright-install' 'Install Playwright + Chromium (no-save)' $why 'npm install --no-save --no-package-lock playwright'
                foreach ($e in $e2eIds) { Skip-Step $e.id $e.title $why $e.line }
            }
            else {
                $pw = Invoke-Step -Id '09-playwright-install' -Title 'Install Playwright + Chromium (no-save, no lockfile change)' -TimeoutMin 25 -Lines @(
                    'call npm install --no-save --no-package-lock --no-audit --no-fund playwright',
                    'call npx --no-install playwright --version',
                    'call npx --no-install playwright install chromium'
                )
                $pkgNow  = Get-Sha (Join-Path $proj 'package.json')
                $lockNow = Get-Sha (Join-Path $proj 'package-lock.json')
                Add-Content -LiteralPath (Join-Path $script:LogDir '09-playwright-install.log') -Encoding UTF8 -Value @(
                    '',
                    ('package.json unchanged by install:      ' + ($pkgNow -eq $pkgBefore)),
                    ('package-lock.json unchanged by install: ' + ($lockNow -eq $lockBefore))
                )
                foreach ($e in $e2eIds) {
                    if ($pw -ne 0) { Skip-Step $e.id $e.title 'Playwright install failed' $e.line; continue }
                    if ($scriptNames -notcontains $e.script) { Skip-Step $e.id $e.title ("package.json has no script '" + $e.script + "'") $e.line; continue }
                    Invoke-Step -Id $e.id -Title $e.title -Lines @($e.line) -TimeoutMin 40 | Out-Null
                }
            }
        }
    }
}
catch {
    $msg = 'Unexpected script error: ' + $_.Exception.Message + ' at ' + $_.InvocationInfo.PositionMessage
    $overallNote = $msg
    Write-Host $msg -ForegroundColor Red
    try { Set-Content -LiteralPath (Join-Path $script:LogDir '99-script-error.txt') -Value $msg -Encoding UTF8 } catch { }
}
finally {
    try {
        # ------------------------------------------------------------- evidence that source was not modified
        $pkgAfter  = Get-Sha (Join-Path $proj 'package.json')
        $lockAfter = Get-Sha (Join-Path $proj 'package-lock.json')
        $diffLines = @()
        if ($manifestBefore -ne $null) {
            $manifestAfter = Get-SourceManifest $proj
            Save-Manifest $manifestAfter (Join-Path $script:LogDir 'source-manifest-after.txt')
            foreach ($k in $manifestBefore.Keys) {
                if (-not $manifestAfter.ContainsKey($k)) { $diffLines += ('REMOVED  ' + $k) }
                elseif ($manifestAfter[$k] -ne $manifestBefore[$k]) { $diffLines += ('MODIFIED ' + $k) }
            }
            foreach ($k in $manifestAfter.Keys) { if (-not $manifestBefore.ContainsKey($k)) { $diffLines += ('ADDED    ' + $k) } }
            $head = @(
                ('package.json     unchanged: ' + ($pkgAfter -eq $pkgBefore)),
                ('package-lock.json unchanged: ' + ($lockAfter -eq $lockBefore)),
                ('files compared (excluding node_modules, dist, .git, caches): ' + $manifestBefore.Count),
                ('differences: ' + $diffLines.Count),
                '(ADDED entries are files created by the run, e.g. test output; MODIFIED/REMOVED should be none)'
            )
            Set-Content -LiteralPath (Join-Path $script:LogDir 'source-integrity.txt') -Value ($head + ($diffLines | Sort-Object)) -Encoding UTF8
        } else {
            Set-Content -LiteralPath (Join-Path $script:LogDir 'source-integrity.txt') -Value 'Source snapshot not taken (run stopped before npm ci).' -Encoding UTF8
        }

        # ------------------------------------------------------------- copy files the run generated (screenshots, reports, json)
        $gen = Join-Path $script:LogDir 'generated-files'
        $count = 0
        $skipDirs = @('node_modules', '.git', 'dist', '.vitest', 'verify-logs')
        $stack = New-Object System.Collections.Stack
        $stack.Push($proj)
        while ($stack.Count -gt 0 -and $count -lt 300) {
            $d = $stack.Pop()
            foreach ($it in (Get-ChildItem -LiteralPath $d -Force -ErrorAction SilentlyContinue)) {
                if ($it.PSIsContainer) { if ($skipDirs -notcontains $it.Name) { $stack.Push($it.FullName) }; continue }
                if ($it.LastWriteTime -lt $script:StartTime) { continue }
                if ($it.Length -gt 25MB) { continue }
                if (@('.png', '.jpg', '.jpeg', '.webm', '.json', '.txt', '.log', '.html', '.md') -notcontains $it.Extension.ToLower()) { continue }
                $rel = $it.FullName.Substring($proj.Length).TrimStart('\')
                $dest = Join-Path $gen $rel
                try {
                    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $dest) | Out-Null
                    Copy-Item -LiteralPath $it.FullName -Destination $dest -Force
                    $count++
                } catch { }
            }
        }

        # ------------------------------------------------------------- summary
        $nPass = @($script:Results | Where-Object { $_.status -eq 'PASS' }).Count
        $nFail = @($script:Results | Where-Object { $_.status -eq 'FAIL' }).Count
        $nSkip = @($script:Results | Where-Object { $_.status -eq 'SKIPPED' }).Count
        if ($nFail -gt 0) { $overall = 'FAIL' } elseif ($nSkip -gt 0 -or $nPass -eq 0) { $overall = 'INCOMPLETE (some steps SKIPPED or none ran)' } else { $overall = 'ALL STEPS PASSED' }

        $sum = New-Object System.Collections.ArrayList
        [void]$sum.Add('EMBERWAKE local verification summary')
        [void]$sum.Add('Overall: ' + $overall + '   (PASS ' + $nPass + ', FAIL ' + $nFail + ', SKIPPED ' + $nSkip + ')')
        if ($overallNote) { [void]$sum.Add('Note: ' + $overallNote) }
        [void]$sum.Add('')
        [void]$sum.Add(('{0,-22} {1,-8} {2,-10} {3,8}  {4}' -f 'STEP', 'STATUS', 'EXIT', 'SECONDS', 'TITLE / NOTE'))
        foreach ($r in $script:Results) {
            if ($r.exitCode -eq $null) { $ec = 'not run' } else { $ec = [string]$r.exitCode }
            $tail = $r.title
            if ($r.note) { $tail = $tail + '  [' + $r.note + ']' }
            [void]$sum.Add(('{0,-22} {1,-8} {2,-10} {3,8}  {4}' -f $r.id, $r.status, $ec, $r.seconds, $tail))
        }
        [void]$sum.Add('')
        [void]$sum.Add('Browser gameplay on real hardware, physical Android, internet multiplayer and 4K performance are NOT covered by this script.')
        Set-Content -LiteralPath (Join-Path $script:LogDir 'summary.txt') -Value $sum -Encoding UTF8
        ($script:Results | ConvertTo-Json -Depth 4) | Set-Content -LiteralPath (Join-Path $script:LogDir 'summary.json') -Encoding UTF8
        Write-Host ''
        Write-Host '================ SUMMARY ================' -ForegroundColor Yellow
        $sum | ForEach-Object { Write-Host $_ }
    } catch {
        Write-Host ('Summary stage error: ' + $_.Exception.Message) -ForegroundColor Red
        try { Add-Content -LiteralPath (Join-Path $script:LogDir '99-script-error.txt') -Value ('Summary stage error: ' + $_.Exception.Message) -Encoding UTF8 } catch { }
    }

    # ----------------------------------------------------------------- ZIP (always attempted)
    try {
        if (Test-Path -LiteralPath $zipPath) { Remove-Item -LiteralPath $zipPath -Force }
        try {
            Compress-Archive -LiteralPath $script:LogDir -DestinationPath $zipPath -Force -ErrorAction Stop
        } catch {
            Add-Type -AssemblyName System.IO.Compression.FileSystem
            [System.IO.Compression.ZipFile]::CreateFromDirectory($script:LogDir, $zipPath)
        }
        if (Test-Path -LiteralPath $zipPath) {
            Write-Host ''
            Write-Host ('LOGS ZIP CREATED: ' + $zipPath) -ForegroundColor Green
            Write-Host 'Upload that one file.'
            try { Start-Process explorer.exe -ArgumentList ('/select,"' + $zipPath + '"') } catch { }
        } else {
            Write-Host ('ZIP was not created. Zip the folder manually: ' + $script:LogDir) -ForegroundColor Red
        }
    } catch {
        Write-Host ('ZIP creation failed: ' + $_.Exception.Message + '. Zip this folder manually: ' + $script:LogDir) -ForegroundColor Red
    }
}

$failedCount = @($script:Results | Where-Object { $_.status -eq 'FAIL' }).Count
$skippedCount = @($script:Results | Where-Object { $_.status -eq 'SKIPPED' }).Count
if ($failedCount -gt 0) { exit 1 }
if ($skippedCount -gt 0) { exit 3 }
exit 0
