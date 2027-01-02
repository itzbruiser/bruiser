@echo off
title Bruiser AI - One-Click Installer
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\install-windows.ps1"
if errorlevel 1 (
    echo.
    echo [Bruiser AI] Setup encountered an error. Review the message above and press any key to close.
    pause >nul
)
