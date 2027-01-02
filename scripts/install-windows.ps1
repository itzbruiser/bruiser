# Bruiser AI - One-Click Windows Installer & Desktop Shortcut Creator
# Double-click Install-Bruiser-AI.bat to run.

$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $RootDir

Write-Host ""
Write-Host "========================================================" -ForegroundColor Cyan
Write-Host "   Bruiser AI — One-Click Windows Setup & Desktop Icon  " -ForegroundColor Cyan
Write-Host "========================================================" -ForegroundColor Cyan
Write-Host ""

# 1. Run prerequisite & dependency setup (keeps existing .env and data/ intact on re-runs/upgrades)
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $RootDir "scripts\setup.ps1")
if ($LASTEXITCODE -ne 0) {
    throw "Prerequisite setup failed."
}

# 2. Create Desktop & Start Menu shortcuts using scripts\bruiser-icon.ico
$WshShell = New-Object -ComObject WScript.Shell
$DesktopDir = [Environment]::GetFolderPath("Desktop")
$StartMenuDir = Join-Path ([Environment]::GetFolderPath("Programs")) "Bruiser AI"
if (-not (Test-Path $StartMenuDir)) {
    New-Item -ItemType Directory -Path $StartMenuDir -Force | Out-Null
}

$IconPath = Join-Path $RootDir "scripts\bruiser-icon.ico"
$StartBat = Join-Path $RootDir "Start-Bruiser-AI.bat"
$StopBat = Join-Path $RootDir "Stop-Bruiser-AI.bat"

function New-BruiserShortcut($ShortcutPath, $TargetPath, $Description) {
    $Shortcut = $WshShell.CreateShortcut($ShortcutPath)
    $Shortcut.TargetPath = $TargetPath
    $Shortcut.WorkingDirectory = $RootDir
    $Shortcut.Description = $Description
    $Shortcut.WindowStyle = 7
    if (Test-Path $IconPath) {
        $Shortcut.IconLocation = "$IconPath,0"
    }
    $Shortcut.Save()
}

$DesktopShortcut = Join-Path $DesktopDir "Bruiser AI.lnk"
New-BruiserShortcut $DesktopShortcut $StartBat "Launch Bruiser AI Virtual Streaming Co-Host"
New-BruiserShortcut (Join-Path $StartMenuDir "Bruiser AI.lnk") $StartBat "Launch Bruiser AI Virtual Streaming Co-Host"
New-BruiserShortcut (Join-Path $StartMenuDir "Stop Bruiser AI.lnk") $StopBat "Stop Bruiser AI background server and tray icon"

Write-Host ""
Write-Host "[OK] Desktop shortcut created : $DesktopShortcut" -ForegroundColor Green
Write-Host "[OK] Start Menu folder ready  : $StartMenuDir" -ForegroundColor Green
Write-Host ""
Write-Host "Next runs:" -ForegroundColor White
Write-Host "  - Double-click the 'Bruiser AI' icon on your Desktop to start." -ForegroundColor Gray
Write-Host "  - Look for the Bruiser AI icon in your Windows taskbar tray while it is running." -ForegroundColor Gray
Write-Host "  - Your linked Twitch/YouTube/TikTok accounts and settings stay saved across restarts and updates." -ForegroundColor Gray
Write-Host ""

$launchNow = Read-Host "Launch Bruiser AI now? [Y/n]"
if ([string]::IsNullOrWhiteSpace($launchNow) -or $launchNow -match '^[Yy]') {
    Write-Host "[Bruiser AI] Starting background server & taskbar tray indicator..." -ForegroundColor Cyan
    Start-Process -FilePath "powershell.exe" -ArgumentList "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$(Join-Path $RootDir 'scripts\start-background.ps1')`"" -WorkingDirectory $RootDir -WindowStyle Hidden
}
