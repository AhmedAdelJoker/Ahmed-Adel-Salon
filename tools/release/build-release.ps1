#!/usr/bin/env pwsh
<#
.SYNOPSIS
    Builds the Windows desktop release package: UI + frozen backend + package
    assertions, in one reproducible command.

.DESCRIPTION
    The shipped desktop app needs two things the old release pipeline never
    produced:

      * frontend/dist  - gitignored, so a clean checkout has no index.html and
        the packaged app opens a blank window (electron-main.cjs resolveIndexHtml).
      * backend/dist/backend.exe - the PyInstaller build of the FastAPI backend.
        Without it the packaged app falls back to `python`, which ENOENTs on a
        salon PC that has no Python installed.

    So this script builds the frontend, builds the backend, packages both with
    electron-builder, and then ASSERTS the result. The assertions are the point:
    a package that cannot start is rejected here instead of reaching a salon.

    PowerShell 5.1 compatible (Windows PowerShell, not only pwsh).

.PARAMETER Phase
    all     - build UI + backend, package, assert, summarise (default).
    build   - build UI + backend only (PyInstaller output ready to package).
    package - package the existing frontend\dist + backend\dist, assert, summarise.

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File tools\release\build-release.ps1

.EXAMPLE
    # Repackage what is already built (frontend\dist + backend\dist).
    powershell -NoProfile -ExecutionPolicy Bypass -File tools\release\build-release.ps1 -Phase package
#>
[CmdletBinding()]
param(
    # Interpreter to freeze the backend with. Default: backend\.venv\Scripts\python.exe,
    # then C:\Python314\python.exe. The shipping interpreter is Python 3.14.
    [string]$Python,

    # Which part of the pipeline to run.
    [ValidateSet('all', 'build', 'package')]
    [string]$Phase = 'all'
)

$ErrorActionPreference = 'Stop'

$RepoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$FrontendDir = Join-Path $RepoRoot 'frontend'
$BackendDir = Join-Path $RepoRoot 'backend'
$PackageRoot = Join-Path (Join-Path $FrontendDir 'dist-electron') 'win-unpacked'
$AssertScript = Join-Path $PSScriptRoot 'assert-package.ps1'
$BackendExe = Join-Path (Join-Path $BackendDir 'dist') 'backend.exe'

function Write-Step {
    param([string]$Message)
    Write-Host ''
    Write-Host ("==> {0}" -f $Message) -ForegroundColor Cyan
}

function Write-Info {
    param([string]$Message)
    Write-Host ("    {0}" -f $Message) -ForegroundColor Gray
}

function Write-Ok {
    param([string]$Message)
    Write-Host ("    OK  {0}" -f $Message) -ForegroundColor Green
}

function Fail {
    param([string]$Message)
    Write-Host ''
    Write-Host ("FAILED: {0}" -f $Message) -ForegroundColor Red
    exit 1
}

function Get-DirectorySize {
    param([string]$Path)
    if (-not (Test-Path -LiteralPath $Path)) { return 0 }
    $sum = (Get-ChildItem -LiteralPath $Path -Recurse -Force -File -ErrorAction SilentlyContinue |
        Measure-Object -Property Length -Sum).Sum
    if ($null -eq $sum) { return 0 }
    return $sum
}

function Format-Size {
    param([double]$Bytes)
    if ($Bytes -ge 1MB) { return ("{0:N1} MB" -f ($Bytes / 1MB)) }
    if ($Bytes -ge 1KB) { return ("{0:N1} KB" -f ($Bytes / 1KB)) }
    return ("{0:N0} B" -f $Bytes)
}

function Invoke-Checked {
    param(
        [string]$FilePath,
        [string[]]$Arguments,
        [string]$WorkingDirectory,
        [string]$Label
    )
    Push-Location $WorkingDirectory
    try {
        & $FilePath @Arguments
        $code = $LASTEXITCODE
    } finally {
        Pop-Location
    }
    if ($code -ne 0) {
        Fail ("{0} failed (exit code {1})." -f $Label, $code)
    }
}

function Resolve-BuildPython {
    param([string]$Explicit)
    if ($Explicit) {
        if (-not (Test-Path -LiteralPath $Explicit)) {
            Fail ("Python interpreter not found: {0}" -f $Explicit)
        }
        return (Resolve-Path -LiteralPath $Explicit).Path
    }
    # The shipping interpreter is Python 3.14: on 3.14 the salon venv resolves
    # rapidocr-onnxruntime 1.2.3, while the 1.4.x wheels stop at Python 3.13.
    $candidates = @(
        (Join-Path (Join-Path $BackendDir '.venv') 'Scripts\python.exe'),
        'C:\Python314\python.exe'
    )
    foreach ($candidate in $candidates) {
        if (Test-Path -LiteralPath $candidate) {
            return (Resolve-Path -LiteralPath $candidate).Path
        }
    }
    Fail ("No Python interpreter found. Looked for: {0}. Install Python 3.14 or create backend\.venv." -f ($candidates -join ', '))
}

function Resolve-ElectronBuilder {
    # Call the LOCAL electron-builder. `npx` would silently download a
    # different version when node_modules is stale, which breaks the promise
    # that the package is reproducible.
    $candidates = @(
        (Join-Path (Join-Path (Join-Path $FrontendDir 'node_modules') '.bin') 'electron-builder.cmd'),
        (Join-Path (Join-Path (Join-Path $FrontendDir 'node_modules') '.bin') 'electron-builder')
    )
    foreach ($candidate in $candidates) {
        if (Test-Path -LiteralPath $candidate) {
            return $candidate
        }
    }
    Fail 'electron-builder is not installed. Run "npm ci" in frontend/ first.'
}

Write-Host 'Salon Management Pro - desktop release build' -ForegroundColor Green
Write-Info ("repo:   {0}" -f $RepoRoot)
Write-Info ("phase:  {0}" -f $Phase)

# --------------------------------------------------------------------------- #
# (a) Frontend
# --------------------------------------------------------------------------- #
if ($Phase -ne 'package') {
    Write-Step 'Frontend build (npm run build)'
    if (-not (Test-Path -LiteralPath (Join-Path $FrontendDir 'node_modules'))) {
        Fail 'frontend\node_modules is missing. Run "npm ci" in frontend/ first.'
    }
    Invoke-Checked -FilePath 'npm' -Arguments @('run', 'build') -WorkingDirectory $FrontendDir -Label 'npm run build'
    $indexHtml = Join-Path (Join-Path $FrontendDir 'dist') 'index.html'
    if (-not (Test-Path -LiteralPath $indexHtml)) {
        Fail ("npm run build produced no dist\index.html ({0})." -f $indexHtml)
    }
    Write-Ok ("frontend built: {0} ({1})" -f $indexHtml, (Format-Size (Get-Item -LiteralPath $indexHtml).Length))
}

# --------------------------------------------------------------------------- #
# (b) Backend (PyInstaller)
# --------------------------------------------------------------------------- #
if ($Phase -ne 'package') {
    Write-Step 'Backend build (PyInstaller)'

    $python = Resolve-BuildPython -Explicit $Python
    Write-Info ("python: {0}" -f $python)

    $pyiVersion = & $python -m PyInstaller --version 2>&1 | Out-String
    if ($LASTEXITCODE -ne 0) {
        Write-Host ''
        Write-Host 'FAILED: PyInstaller is not installed for this interpreter.' -ForegroundColor Red
        Write-Host 'Install the pinned build dependencies first:' -ForegroundColor Yellow
        Write-Host ("    {0} -m pip install -r backend\requirements-build.txt" -f $python) -ForegroundColor Yellow
        exit 1
    }
    Write-Info ("PyInstaller: {0}" -f $pyiVersion.Trim())

    # backend.spec bundles 'uploads' as data. The directory is gitignored, so
    # it does not exist on a clean checkout and PyInstaller would abort with
    # "Unable to find 'uploads' when adding binary and data files."
    $uploadsDir = Join-Path $BackendDir 'uploads'
    if (-not (Test-Path -LiteralPath $uploadsDir)) {
        Write-Info 'creating backend\uploads (required by backend.spec)'
        New-Item -ItemType Directory -Force -Path $uploadsDir | Out-Null
    }

    Invoke-Checked -FilePath $python -Arguments @('-m', 'PyInstaller', '--clean', 'backend.spec') `
        -WorkingDirectory $BackendDir -Label 'PyInstaller build'

    if (-not (Test-Path -LiteralPath $BackendExe)) {
        Fail ("PyInstaller produced no {0}." -f $BackendExe)
    }
    Write-Ok ("backend built: {0} ({1})" -f $BackendExe, (Format-Size (Get-Item -LiteralPath $BackendExe).Length))
}

if ($Phase -eq 'build') {
    Write-Host ''
    Write-Host 'Build phase complete - run with -Phase package to package it.' -ForegroundColor Green
    exit 0
}

# --------------------------------------------------------------------------- #
# The migration assets travel next to the executable, so the packaged backend
# can migrate a fresh database without a source checkout next to it.
# --------------------------------------------------------------------------- #
Write-Step 'Staging migration assets next to backend.exe'
$stagedAlembicIni = Join-Path (Join-Path $BackendDir 'dist') 'alembic.ini'
$stagedAlembicDir = Join-Path (Join-Path $BackendDir 'dist') 'alembic'
Copy-Item -LiteralPath (Join-Path $BackendDir 'alembic.ini') -Destination $stagedAlembicIni -Force
if (Test-Path -LiteralPath $stagedAlembicDir) {
    Remove-Item -LiteralPath $stagedAlembicDir -Recurse -Force
}
Copy-Item -LiteralPath (Join-Path $BackendDir 'alembic') -Destination $stagedAlembicDir -Recurse -Force
Write-Ok ("staged: {0}" -f $stagedAlembicIni)

# --------------------------------------------------------------------------- #
# (c) Package
# --------------------------------------------------------------------------- #
Write-Step 'Package (electron-builder --win --dir)'
$builder = Resolve-ElectronBuilder
Invoke-Checked -FilePath $builder -Arguments @('--win', '--dir') `
    -WorkingDirectory $FrontendDir -Label 'electron-builder'
if (-not (Test-Path -LiteralPath $PackageRoot)) {
    Fail ("electron-builder produced no {0}." -f $PackageRoot)
}
Write-Ok ("package: {0}" -f $PackageRoot)

# --------------------------------------------------------------------------- #
# (d) Assertions - the gate that makes the defect unshippable again
# --------------------------------------------------------------------------- #
Write-Step 'Package assertions'
& $AssertScript -PackageRoot $PackageRoot
if ($LASTEXITCODE -ne 0) {
    Fail 'package assertions failed - this package must not be published.'
}

# --------------------------------------------------------------------------- #
# (e) Summary
# --------------------------------------------------------------------------- #
Write-Host ''
Write-Host 'Release summary' -ForegroundColor Green
Write-Host '--------------------------------------------------------------' -ForegroundColor DarkGray
$packagedIndex = Join-Path (Join-Path (Join-Path $PackageRoot 'resources') 'app') 'dist\index.html'
$packagedExe = Join-Path (Join-Path (Join-Path $PackageRoot 'resources') 'backend') 'dist\backend.exe'
Write-Host ("  package root : {0} ({1})" -f $PackageRoot, (Format-Size (Get-DirectorySize $PackageRoot)))
if (Test-Path -LiteralPath $packagedIndex) {
    Write-Host ("  UI           : {0} ({1})" -f $packagedIndex, (Format-Size (Get-Item -LiteralPath $packagedIndex).Length))
}
if (Test-Path -LiteralPath $packagedExe) {
    Write-Host ("  backend      : {0} ({1})" -f $packagedExe, (Format-Size (Get-Item -LiteralPath $packagedExe).Length))
}
Write-Host ("  data dir     : {0}\SalonProData\Data" -f (Split-Path -Parent $PackageRoot))
Write-Host '--------------------------------------------------------------' -ForegroundColor DarkGray
Write-Host 'Release build complete.' -ForegroundColor Green
exit 0
