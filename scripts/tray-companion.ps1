# Bruiser AI - Windows System Tray Companion & Stream-End Watcher
# Shows a persistent taskbar tray icon while Bruiser AI is running and pops a balloon alert when your stream ends.

$ErrorActionPreference = "SilentlyContinue"

$RootDir = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$LogDir = Join-Path $RootDir "logs"
if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Path $LogDir | Out-Null }
$TrayPidFile = Join-Path $LogDir "bruiser-tray.pid"

# Prevent duplicate tray icons with a named mutex
$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, "Global\BruiserAITrayCompanion", [ref]$createdNew)
if (-not $createdNew) {
    exit 0
}

Set-Content -Path $TrayPidFile -Value $PID -Force

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$IconPath = Join-Path $RootDir "scripts\bruiser-icon.ico"
$TrayIconObj = $null
if (Test-Path $IconPath) {
    try { $TrayIconObj = New-Object System.Drawing.Icon($IconPath) } catch { $TrayIconObj = $null }
}
if (-not $TrayIconObj) {
    $TrayIconObj = [System.Drawing.SystemIcons]::Application
}

$notifyIcon = New-Object System.Windows.Forms.NotifyIcon
$notifyIcon.Icon = $TrayIconObj
$notifyIcon.Text = "Bruiser AI — Running on localhost:3000"
$notifyIcon.Visible = $true

$contextMenu = New-Object System.Windows.Forms.ContextMenuStrip

$statusItem = New-Object System.Windows.Forms.ToolStripMenuItem("Bruiser AI · Running")
$statusItem.Enabled = $false
$openItem = New-Object System.Windows.Forms.ToolStripMenuItem("Open Dashboard (localhost:3000)")
$clipItem = New-Object System.Windows.Forms.ToolStripMenuItem("Create Twitch Clip Now")
$toggleAiItem = New-Object System.Windows.Forms.ToolStripMenuItem("Pause AI Responses")
$logsItem = New-Object System.Windows.Forms.ToolStripMenuItem("Open Logs Folder")
$stopItem = New-Object System.Windows.Forms.ToolStripMenuItem("Stop Bruiser AI & Exit")

$contextMenu.Items.Add($statusItem) | Out-Null
$contextMenu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator)) | Out-Null
$contextMenu.Items.Add($openItem) | Out-Null
$contextMenu.Items.Add($clipItem) | Out-Null
$contextMenu.Items.Add($toggleAiItem) | Out-Null
$contextMenu.Items.Add($logsItem) | Out-Null
$contextMenu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator)) | Out-Null
$contextMenu.Items.Add($stopItem) | Out-Null

$notifyIcon.ContextMenuStrip = $contextMenu

$script:lastAiEnabled = $true
$script:streamEndNotifiedAt = $null
$script:missedPolls = 0

function Stop-BruiserCleanly {
    try {
        Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:3000/api/system/shutdown" -Headers @{ "X-Requested-With" = "bruiser-tray" } -TimeoutSec 3 | Out-Null
        Start-Sleep -Milliseconds 600
    } catch {}
    $stopScript = Join-Path $RootDir "scripts\stop-background.ps1"
    if (Test-Path $stopScript) {
        Start-Process -FilePath "powershell.exe" -ArgumentList "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$stopScript`" -Silent" -WindowStyle Hidden
    }
    $notifyIcon.Visible = $false
    $notifyIcon.Dispose()
    Remove-Item $TrayPidFile -Force -ErrorAction SilentlyContinue
    [System.Windows.Forms.Application]::Exit()
}

$openItem.Add_Click({
    Start-Process "http://localhost:3000"
})

$notifyIcon.Add_DoubleClick({
    Start-Process "http://localhost:3000"
})

$clipItem.Add_Click({
    try {
        $body = @{ requestedBy = "Streamer"; source = "tray" } | ConvertTo-Json
        $res = Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:3000/api/twitch/clip" -ContentType "application/json" -Body $body -TimeoutSec 8
        $clipUrl = $res.clip.url
        $notifyIcon.BalloonTipIcon = [System.Windows.Forms.ToolTipIcon]::Info
        $notifyIcon.BalloonTipTitle = "Bruiser AI — Clip Saved"
        $notifyIcon.BalloonTipText = "Twitch clip created: $clipUrl"
        $notifyIcon.ShowBalloonTip(6000)
    } catch {
        $notifyIcon.BalloonTipIcon = [System.Windows.Forms.ToolTipIcon]::Warning
        $notifyIcon.BalloonTipTitle = "Bruiser AI — Clip Failed"
        $notifyIcon.BalloonTipText = "Could not create clip. Make sure Twitch is linked and your stream is live."
        $notifyIcon.ShowBalloonTip(6000)
    }
})

$toggleAiItem.Add_Click({
    try {
        $nextEnabled = -not $script:lastAiEnabled
        $body = @{ aiEnabled = $nextEnabled; emergencyMuted = $false } | ConvertTo-Json
        Invoke-RestMethod -Method Put -Uri "http://127.0.0.1:3000/api/settings" -ContentType "application/json" -Body $body -TimeoutSec 4 | Out-Null
        $script:lastAiEnabled = $nextEnabled
        $toggleAiItem.Text = if ($nextEnabled) { "Pause AI Responses" } else { "Resume AI Responses" }
    } catch {}
})

$logsItem.Add_Click({
    if (Test-Path $LogDir) { Start-Process "explorer.exe" -ArgumentList "`"$LogDir`"" }
})

$stopItem.Add_Click({
    Stop-BruiserCleanly
})

$notifyIcon.Add_BalloonTipClicked({
    if ($script:streamEndNotifiedAt) {
        try {
            Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:3000/api/stream/ack-ended" -TimeoutSec 3 | Out-Null
        } catch {}
        $choice = [System.Windows.Forms.MessageBox]::Show(
            "Your stream has ended and Bruiser AI is still running in the background.`r`n`r`nWould you like to stop Bruiser AI now?",
            "Bruiser AI — Stream Ended",
            [System.Windows.Forms.MessageBoxButtons]::YesNo,
            [System.Windows.Forms.MessageBoxIcon]::Question
        )
        if ($choice -eq [System.Windows.Forms.DialogResult]::Yes) {
            Stop-BruiserCleanly
        }
    }
})

# Startup confirmation balloon so the streamer immediately knows the tray icon is active
$notifyIcon.BalloonTipIcon = [System.Windows.Forms.ToolTipIcon]::Info
$notifyIcon.BalloonTipTitle = "Bruiser AI is Running"
$notifyIcon.BalloonTipText = "Running in the background on localhost:3000. Right-click this taskbar icon anytime to pause or stop."
$notifyIcon.ShowBalloonTip(5000)

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 15000
$timer.Add_Tick({
    try {
        $resp = Invoke-RestMethod -Method Get -Uri "http://127.0.0.1:3000/api/stream/status" -TimeoutSec 3
        $script:missedPolls = 0
        $script:lastAiEnabled = [bool]$resp.aiEnabled
        $toggleAiItem.Text = if ($script:lastAiEnabled) { "Pause AI Responses" } else { "Resume AI Responses" }

        $isLive = [bool]$resp.stream.isLive
        $aiLabel = if ($resp.emergencyMuted) { "Muted" } elseif ($resp.aiEnabled) { "AI Active" } else { "AI Paused" }
        $liveLabel = if ($isLive) { "LIVE" } else { "Offline" }
        $statusItem.Text = "Bruiser AI v$($resp.version) · $aiLabel · Stream $liveLabel"
        $tip = "Bruiser AI ($aiLabel · Stream $liveLabel)"
        if ($tip.Length -gt 63) { $tip = $tip.Substring(0, 63) }
        $notifyIcon.Text = $tip

        if ([bool]$resp.stream.justEnded -and $resp.stream.endedAt -and $script:streamEndNotifiedAt -ne $resp.stream.endedAt) {
            $script:streamEndNotifiedAt = $resp.stream.endedAt
            $notifyIcon.BalloonTipIcon = [System.Windows.Forms.ToolTipIcon]::Info
            $notifyIcon.BalloonTipTitle = "Bruiser AI — Stream Ended"
            $notifyIcon.BalloonTipText = "Your stream just went offline. Click this popup to close Bruiser AI, or right-click the tray icon later."
            $notifyIcon.ShowBalloonTip(10000)
        }
    } catch {
        $script:missedPolls += 1
        if ($script:missedPolls -ge 3) {
            $timer.Stop()
            $notifyIcon.Visible = $false
            $notifyIcon.Dispose()
            Remove-Item $TrayPidFile -Force -ErrorAction SilentlyContinue
            [System.Windows.Forms.Application]::Exit()
        }
    }
})
$timer.Start()

[System.Windows.Forms.Application]::Run()
$mutex.ReleaseMutex() | Out-Null
$mutex.Dispose()
