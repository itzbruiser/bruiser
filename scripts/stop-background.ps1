# Bruiser AI - Stop Background Server (Windows PowerShell)

$ErrorActionPreference = "SilentlyContinue"

$RootDir = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$PidFile = Join-Path $RootDir "logs\bruiser.pid"

$stopped = $false

if (Test-Path $PidFile) {
    $pidText = (Get-Content $PidFile -Raw).Trim()
    if ($pidText -match '^\d+$') {
        & taskkill /PID $pidText /T /F | Out-Null
        $stopped = $true
    }
    Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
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

if ($stopped) {
    Write-Host "[OK] Bruiser AI background server stopped." -ForegroundColor Green
} else {
    Write-Host "[INFO] Bruiser AI was not running on port 3000." -ForegroundColor Yellow
}
Start-Sleep -Seconds 2
