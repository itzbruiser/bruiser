# Bruiser AI - Background Launcher (Windows PowerShell)
# Invoked silently by Start-Bruiser-AI.bat

$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $RootDir

function Refresh-SessionPath {
    $machinePath = [System.Environment]::GetEnvironmentVariable("Path", "Machine")
    $userPath = [System.Environment]::GetEnvironmentVariable("Path", "User")
    $combined = @($machinePath, $userPath, "$env:ProgramFiles\nodejs") | Where-Object { -not [string]::IsNullOrWhiteSpace($_) }
    $env:Path = ($combined -join ";")
}

function Test-PortOpen($port) {
    $client = $null
    try {
        $client = New-Object System.Net.Sockets.TcpClient
        $iar = $client.BeginConnect("127.0.0.1", $port, $null, $null)
        $connected = $iar.AsyncWaitHandle.WaitOne(300, $false)
        if ($connected -and $client.Connected) {
            $client.EndConnect($iar)
            return $true
        }
        return $false
    } catch {
        return $false
    } finally {
        if ($client) { $client.Dispose() }
    }
}

Refresh-SessionPath

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $RootDir "scripts\setup.ps1")
    Refresh-SessionPath
}

if (-not (Test-Path (Join-Path $RootDir "node_modules")) -or -not (Test-Path (Join-Path $RootDir ".env"))) {
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $RootDir "scripts\setup.ps1")
    Refresh-SessionPath
}

$trayScript = Join-Path $RootDir "scripts\tray-companion.ps1"

function Start-TrayCompanion {
    if (Test-Path $trayScript) {
        Start-Process -FilePath "powershell.exe" -ArgumentList "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -STA -File `"$trayScript`"" -WorkingDirectory $RootDir -WindowStyle Hidden
    }
}

if (Test-PortOpen 3000) {
    Start-TrayCompanion
    Start-Process "http://localhost:3000"
    exit 0
}

$logDir = Join-Path $RootDir "logs"
if (-not (Test-Path $logDir)) {
    New-Item -ItemType Directory -Path $logDir | Out-Null
}

$nodeCmd = (Get-Command node).Source
$runnerScript = Join-Path $RootDir "scripts\run-with-logs.mjs"

Start-Process -FilePath $nodeCmd -ArgumentList "`"$runnerScript`"" -WorkingDirectory $RootDir -WindowStyle Hidden

$ready = $false
for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Milliseconds 500
    if (Test-PortOpen 3000) {
        $ready = $true
        break
    }
}

if ($ready) {
    Start-TrayCompanion
    Start-Process "http://localhost:3000"
} else {
    $logFile = Join-Path $logDir "bruiser.log"
    if (Test-Path $logFile) {
        Start-Process "notepad.exe" -ArgumentList "`"$logFile`""
    }
}
