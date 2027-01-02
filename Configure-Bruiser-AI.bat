@echo off
setlocal
cd /d "%~dp0"
if exist "%~dp0BruiserSetup.exe" (
  start "" "%~dp0BruiserSetup.exe"
  exit /b 0
)
powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0scripts\configure-gui.ps1" -AppRoot "%~dp0"
