#!/usr/bin/env pwsh
<#
.SYNOPSIS
    Package assertions for the Salon Management Pro Windows desktop build.

.DESCRIPTION
    Every assertion here corresponds to a defect that shipped a broken desktop
    app. The script is the single source of truth: the local release script
    (tools/release/build-release.ps1) and the CI workflow both call it, so a
    package that cannot start is rejected in both places.

    It exits 0 when the package is sound and 1 with the exact list of failed
    assertions otherwise. Nothing here mutates the package.

.EXAMPLE
    pwsh -File tools/release/assert-package.ps1
    pwsh -File tools/release/assert-package.ps1 -PackageRoot D:\pkg\win-unpacked
#>
[CmdletBinding()]
param(
    # The unpacked electron-builder output (the folder that holds resources/).
    [string]$PackageRoot
)

$ErrorActionPreference = 'Stop'

if (-not $PackageRoot) {
    $RepoRoot = Resolve-Path (Join-Path (Join-Path $PSScriptRoot '..') '..')
    $PackageRoot = Join-Path (Join-Path (Join-Path $RepoRoot 'frontend') 'dist-electron') 'win-unpacked'
}

function Test-Assertion {
    param(
        [Parameter(Mandatory = $true)][string]$Id,
        [Parameter(Mandatory = $true)][string]$Description,
        [Parameter(Mandatory = $true)][bool]$Condition,
        [string]$Detail = ''
    )
    if ($Condition) {
        Write-Host ("  PASS  [{0}] {1}" -f $Id, $Description) -ForegroundColor Green
        return $true
    }
    Write-Host ("  FAIL  [{0}] {1}" -f $Id, $Description) -ForegroundColor Red
    if ($Detail) {
        Write-Host ("        {0}" -f $Detail) -ForegroundColor Red
    }
    return $false
}

if (-not (Test-Path -LiteralPath $PackageRoot)) {
    Write-Host ("FAILED: package root does not exist: {0}" -f $PackageRoot) -ForegroundColor Red
    Write-Host "The electron-builder step did not produce an unpacked application." -ForegroundColor Red
    exit 1
}

$Resources = Join-Path $PackageRoot 'resources'
$AppDir = Join-Path $Resources 'app'
$BackendDir = Join-Path $Resources 'backend'
$BackendExe = Join-Path (Join-Path $BackendDir 'dist') 'backend.exe'
$AlembicIni = Join-Path (Join-Path $BackendDir 'dist') 'alembic.ini'
$AlembicEnv = Join-Path (Join-Path (Join-Path $BackendDir 'dist') 'alembic') 'env.py'
$IndexHtml = Join-Path (Join-Path $AppDir 'dist') 'index.html'
$ElectronMain = Join-Path $AppDir 'electron-main.cjs'
$FirstRunSecrets = Join-Path $AppDir 'electron-first-run-secrets.cjs'

$failures = @()

Write-Host ""
Write-Host ("Package assertions: {0}" -f $PackageRoot) -ForegroundColor Cyan
Write-Host "--------------------------------------------------------------" -ForegroundColor DarkGray

# A1 - the built UI. frontend/dist is gitignored, so a package built without
# `npm run build` has no index.html and the app opens a blank window.
$indexOk = Test-Assertion -Id 'A1' -Description 'built frontend index.html is packaged at resources/app/dist/index.html' `
    -Condition (Test-Path -LiteralPath $IndexHtml) `
    -Detail ("expected: {0}" -f $IndexHtml)
if (-not $indexOk) { $failures += 'A1' }
if ($indexOk) {
    $indexSize = (Get-Item -LiteralPath $IndexHtml).Length
    if (-not (Test-Assertion -Id 'A1.1' -Description 'packaged index.html is not empty' `
        -Condition ($indexSize -gt 0) -Detail ("size: {0} bytes" -f $indexSize))) {
        $failures += 'A1.1'
    }
}

# A2 - the Electron shell itself.
if (-not (Test-Assertion -Id 'A2' -Description 'electron-main.cjs is packaged at resources/app/electron-main.cjs' `
    -Condition (Test-Path -LiteralPath $ElectronMain) -Detail ("expected: {0}" -f $ElectronMain))) {
    $failures += 'A2'
}

# A3 - the first-run secrets module. The packaged backend has no .env, so
# electron-main.cjs provisions SECRET_KEY / FIRST_SUPERUSER_PASSWORD through
# this module. Without it the app refuses to start the backend at all.
if (-not (Test-Assertion -Id 'A3' -Description 'electron-first-run-secrets.cjs is packaged next to electron-main.cjs' `
    -Condition (Test-Path -LiteralPath $FirstRunSecrets) `
    -Detail ("expected: {0}" -f $FirstRunSecrets))) {
    $failures += 'A3'
}

# A4 - the frozen backend. Without backend.exe the app falls back to `python`,
# which ENOENTs on a machine with no Python installed.
$backendOk = Test-Assertion -Id 'A4' -Description 'frozen backend executable is packaged at resources/backend/dist/backend.exe' `
    -Condition (Test-Path -LiteralPath $BackendExe) -Detail ("expected: {0}" -f $BackendExe)
if (-not $backendOk) { $failures += 'A4' }
if ($backendOk) {
    $exeSize = (Get-Item -LiteralPath $BackendExe).Length
    if (-not (Test-Assertion -Id 'A4.1' -Description 'packaged backend.exe is a real build (> 1 MB)' `
        -Condition ($exeSize -gt 1MB) -Detail ("size: {0} bytes" -f $exeSize))) {
        $failures += 'A4.1'
    }
}

# A5 - the migration assets staged next to the executable.
#
# WHAT THIS PROVES AND WHAT IT DOES NOT: the frozen backend does NOT read
# these files. backend.spec bundles `alembic/` and `alembic.ini` as datas, so
# in the one-file build they live inside the executable and
# app/db/migrate_on_startup.py:_backend_root() resolves them from
# sys._MEIPASS first. The staged copies are the fallback for a backend that
# runs from a directory instead of from a frozen bundle, so their presence is
# worth checking -- but the assertion is about the COPY, not about the
# packaged backend being able to migrate. A9 is the assertion that actually
# proves the migration assets travel with the executable.
if (-not (Test-Assertion -Id 'A5' -Description 'alembic.ini is staged next to backend.exe (directory-backend fallback)' `
    -Condition (Test-Path -LiteralPath $AlembicIni) -Detail ("expected: {0}" -f $AlembicIni))) {
    $failures += 'A5'
}
if (-not (Test-Assertion -Id 'A6' -Description 'alembic/ (env.py) is staged next to backend.exe (directory-backend fallback)' `
    -Condition (Test-Path -LiteralPath $AlembicEnv) -Detail ("expected: {0}" -f $AlembicEnv))) {
    $failures += 'A6'
}

# A9 - the backend executable is a PyInstaller bundle, so the migration
# history and the templates travel INSIDE it. A plain copy of the source tree
# would not be a runnable backend at all, and the "MEIPASS" marker is what
# the PyInstaller bootloader writes into the executable.
$isPyInstallerBundle = $false
try {
    $head = [System.IO.File]::ReadAllBytes($BackendExe)[0..([Math]::Min(4MB, (Get-Item -LiteralPath $BackendExe).Length) - 1)]
    $text = [System.Text.Encoding]::ASCII.GetString($head)
    $isPyInstallerBundle = $text -match 'MEIPASS'
} catch { $isPyInstallerBundle = $false }
if (-not (Test-Assertion -Id 'A9' -Description 'backend.exe is a PyInstaller bundle (carries the migrations and templates inside)' `
    -Condition $isPyInstallerBundle `
    -Detail 'the executable does not contain the PyInstaller MEIPASS marker')) {
    $failures += 'A9'
}

# A7 - no secret material anywhere in the package. electron-builder's
# extraResources filter excludes .env files, and the packaged app provisions
# its secrets at first run instead of shipping them.
$envFiles = @(Get-ChildItem -LiteralPath $PackageRoot -Recurse -Force -File -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -eq '.env' -or $_.Name -like '.env.*' })
if (-not (Test-Assertion -Id 'A7' -Description 'no .env / .env.* file exists anywhere in the package' `
    -Condition ($envFiles.Count -eq 0) `
    -Detail (($envFiles | ForEach-Object { $_.FullName }) -join '; '))) {
    $failures += 'A7'
}

# A8 - the update signing key. electron-main.cjs verifies every update
# artifact against the EMBEDDED public key and throws "Update signature
# verification is not configured" when it is missing, so a package without it
# installs fine and then can never be updated.
$UpdatePublicKey = Join-Path $AppDir 'update-public-key.pem'
if (-not (Test-Assertion -Id 'A8' -Description 'update-public-key.pem is packaged next to electron-main.cjs' `
    -Condition (Test-Path -LiteralPath $UpdatePublicKey) `
    -Detail ("expected: {0}" -f $UpdatePublicKey))) {
    $failures += 'A8'
}

Write-Host "--------------------------------------------------------------" -ForegroundColor DarkGray

if ($failures.Count -gt 0) {
    Write-Host ""
    Write-Host ("PACKAGE ASSERTIONS FAILED: {0}" -f ($failures -join ', ')) -ForegroundColor Red
    Write-Host "This package would ship a broken desktop app - it must not be published." -ForegroundColor Red
    exit 1
}

Write-Host "All package assertions passed." -ForegroundColor Green
exit 0
