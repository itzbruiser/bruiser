# Bruiser AI - Stop Background Server & Tray Companion (Windows PowerShell)

param(
    [switch]$Silent
)

$ErrorActionPreference = "SilentlyContinue"

$RootDir = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$PidFile = Join-Path $RootDir "logs\bruiser.pid"
$TrayPidFile = Join-Path $RootDir "logs\bruiser-tray.pid"

$stopped = $false

# 1. Request graceful shutdown first so SQLite flushes WAL and disconnects Twitch/YouTube cleanly
try {
    Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:3000/api/system/shutdown" -Headers @{ "X-Requested-With" = "bruiser-tray" } -TimeoutSec 2 | Out-Null
    Start-Sleep -Milliseconds 700
    $stopped = $true
} catch {}

if (Test-Path $PidFile) {
    $pidText = (Get-Content $PidFile -Raw).Trim()
    if ($pidText -match '^\d+$') {
        & taskkill /PID $pidText /T /F | Out-Null
        $stopped = $true
    }
    Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
}

if (Test-Path $TrayPidFile) {
    $trayPidText = (Get-Content $TrayPidFile -Raw).Trim()
    if ($trayPidText -match '^\d+$') {
        & taskkill /PID $trayPidText /T /F | Out-Null
    }
    Remove-Item $TrayPidFile -Force -ErrorAction SilentlyContinue
}

if (Get-Command Get-NetTCPConnection -ErrorAction SilentlyContinue) {
    $conns = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue
    foreach ($c in $conns) {
        if ($c.OwningProcess -and $c.OwningProcess -gt 0) {
            & taskkill /PID $c.OwningProcess /T /F | Out-Null
            $stopped = $true
        }
    }
}

if (-not $Silent) {
    if ($stopped) {
        Write-Host "[OK] Bruiser AI background server and tray icon stopped." -ForegroundColor Green
    } else {
        Write-Host "[INFO] Bruiser AI was not running on port 3000." -ForegroundColor Yellow
    }
    Start-Sleep -Seconds 2
}
