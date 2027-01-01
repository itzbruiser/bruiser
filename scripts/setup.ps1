# Bruiser AI - First-Run Prerequisite & Setup Script (Windows PowerShell)
# Usage: powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1 [-Start]

param(
    [switch]$Start
)

$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $RootDir

$RequiredNodeMajor = 22

function Write-Info($msg) { Write-Host "[Bruiser Setup] $msg" -ForegroundColor Cyan }
function Write-Ok($msg)   { Write-Host "[OK] $msg" -ForegroundColor Green }
function Write-Warn($msg) { Write-Host "[WARN] $msg" -ForegroundColor Yellow }
function Write-Err($msg)  { Write-Host "[ERROR] $msg" -ForegroundColor Red }

function Get-NodeMajor {
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
        return 0
    }
    try {
        $ver = (& node -v 2>$null)
        if (-not $ver) { return 0 }
        $clean = $ver.ToString().Trim().TrimStart('v')
        return [int]($clean.Split('.')[0])
    } catch {
        return 0
    }
}

function Refresh-SessionPath {
    $machinePath = [System.Environment]::GetEnvironmentVariable("Path", "Machine")
    $userPath = [System.Environment]::GetEnvironmentVariable("Path", "User")
    $combined = @($machinePath, $userPath, "$env:ProgramFiles\nodejs") | Where-Object { -not [string]::IsNullOrWhiteSpace($_) }
    $env:Path = ($combined -join ";")
}

Write-Info "Checking Node.js prerequisite (requires Node.js >= $RequiredNodeMajor)..."
$nodeMajor = Get-NodeMajor
if ($nodeMajor -eq 0) {
    Refresh-SessionPath
    $nodeMajor = Get-NodeMajor
}

if ($nodeMajor -lt $RequiredNodeMajor) {
    Write-Warn "Detected Node.js major version: $nodeMajor (need >= $RequiredNodeMajor for built-in node:sqlite)."
    if (Get-Command winget -ErrorAction SilentlyContinue) {
        Write-Info "Installing Node.js LTS (v22+) via winget..."
        & winget install OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
        Refresh-SessionPath
        $nodeMajor = Get-NodeMajor
    }
    if ($nodeMajor -lt $RequiredNodeMajor) {
        Write-Err "Please install Node.js 22 LTS (or newer) from https://nodejs.org/en/download, restart PowerShell, and re-run this script."
        exit 1
    }
}
Write-Ok "Node.js $(& node -v) & npm $(& npm -v) detected."

Write-Info "Verifying built-in SQLite (node:sqlite)..."
& node -e "import('node:sqlite').then(() => process.exit(0)).catch(() => process.exit(1))"
if ($LASTEXITCODE -ne 0) {
    Write-Err "Your Node.js build does not expose node:sqlite. Upgrade to Node.js 22.13+ (or 24+)."
    exit 1
}
Write-Ok "node:sqlite verified."

Write-Info "Installing npm dependencies..."
if (Test-Path "package-lock.json") {
    & npm ci
} else {
    & npm install
}
if ($LASTEXITCODE -ne 0) { throw "npm install failed." }
Write-Ok "Dependencies installed."

if (-not (Test-Path "data")) {
    New-Item -ItemType Directory -Path "data" | Out-Null
}

if (-not (Test-Path ".env")) {
    if (-not (Test-Path ".env.example")) {
        Write-Err ".env.example not found."
        exit 1
    }
    Copy-Item ".env.example" ".env"
    Write-Ok "Created .env from .env.example."

    $geminiKey = Read-Host "Enter your GEMINI_API_KEY (or press Enter to configure later in .env)"
    $appUrl = Read-Host "Enter APP_URL [http://localhost:3000]"
    if ([string]::IsNullOrWhiteSpace($appUrl)) { $appUrl = "http://localhost:3000" }

    $envContent = Get-Content ".env" -Raw
    if (-not [string]::IsNullOrWhiteSpace($geminiKey)) {
        $safeGeminiKey = $geminiKey.Trim().Replace('$', '$$')
        $envContent = $envContent -replace '(?m)^GEMINI_API_KEY=.*$', "GEMINI_API_KEY=`"$safeGeminiKey`""
        Write-Ok "Saved GEMINI_API_KEY to .env."
    } else {
        Write-Warn "Skipped GEMINI_API_KEY - remember to set it in .env before using AI replies or TTS."
    }
    $safeAppUrl = $appUrl.Trim().Replace('$', '$$')
    $envContent = $envContent -replace '(?m)^APP_URL=.*$', "APP_URL=`"$safeAppUrl`""
    Set-Content -Path ".env" -Value $envContent -NoNewline
    Write-Ok "Set APP_URL=$appUrl in .env."
} else {
    Write-Ok ".env already exists - keeping your existing configuration."
}

Write-Info "Running TypeScript typecheck (npm run lint)..."
& npm run lint
if ($LASTEXITCODE -ne 0) { throw "TypeScript lint failed." }
Write-Ok "TypeScript check passed."

Write-Info "Building frontend bundle (npm run build)..."
& npm run build
if ($LASTEXITCODE -ne 0) { throw "Frontend build failed." }
Write-Ok "Production build succeeded."

Write-Host ""
Write-Ok "Bruiser AI is ready for first run!"
Write-Host "  Start development server : npm run dev"
Write-Host "  Start production server  : npm start"
Write-Host "  Dashboard URL            : http://localhost:3000"
Write-Host "  OBS Browser Overlay URL  : http://localhost:3000/?overlay=all"
Write-Host "  Note: If Node.js was just installed, open a new PowerShell window before running npm."
Write-Host ""

if ($Start) {
    Write-Info "Starting Bruiser AI development server..."
    & npm run dev
}
