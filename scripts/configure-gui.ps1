param(
  [string]$AppRoot = (Split-Path -Parent $PSScriptRoot)
)

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$envPath = Join-Path $AppRoot ".env"
$existing = @{}
if (Test-Path $envPath) {
  foreach ($line in (Get-Content $envPath)) {
    $t = $line.Trim()
    if (-not $t -or $t.StartsWith("#")) { continue }
    $idx = $t.IndexOf("=")
    if ($idx -gt 0) {
      $k = $t.Substring(0, $idx).Trim()
      $v = $t.Substring($idx + 1).Trim().Trim('"')
      $existing[$k] = $v
    }
  }
}

$form = New-Object System.Windows.Forms.Form
$form.Text = "Bruiser AI - Local API Key Setup Helper"
$form.Size = New-Object System.Drawing.Size(540, 440)
$form.StartPosition = "CenterScreen"
$form.FormBorderStyle = "FixedDialog"
$form.MaximizeBox = $false

function Add-Field($label, $key, $y, $secret) {
  $lbl = New-Object System.Windows.Forms.Label
  $lbl.Text = $label
  $lbl.Location = New-Object System.Drawing.Point(20, $y)
  $lbl.AutoSize = $true
  $form.Controls.Add($lbl)

  $box = New-Object System.Windows.Forms.TextBox
  $box.Location = New-Object System.Drawing.Point(20, ($y + 20))
  $box.Size = New-Object System.Drawing.Size(480, 24)
  if ($secret) { $box.UseSystemPasswordChar = $true }
  if ($existing.ContainsKey($key)) { $box.Text = $existing[$key] }
  $form.Controls.Add($box)
  return $box
}

$geminiBox = Add-Field "Google Gemini API Key (Free Tier - https://aistudio.google.com/apikey)" "GEMINI_API_KEY" 20 $true
$twitchIdBox = Add-Field "Twitch Client ID (Optional - https://dev.twitch.tv/console/apps)" "TWITCH_CLIENT_ID" 80 $false
$twitchSecBox = Add-Field "Twitch Client Secret (Optional)" "TWITCH_CLIENT_SECRET" 140 $true
$ytIdBox = Add-Field "YouTube OAuth Client ID (Optional)" "YOUTUBE_CLIENT_ID" 200 $false
$ytSecBox = Add-Field "YouTube OAuth Client Secret (Optional)" "YOUTUBE_CLIENT_SECRET" 260 $true

$saveBtn = New-Object System.Windows.Forms.Button
$saveBtn.Text = "Save .env & Close"
$saveBtn.Location = New-Object System.Drawing.Point(20, 335)
$saveBtn.Size = New-Object System.Drawing.Size(180, 34)
$saveBtn.Add_Click({
  if (Test-Path $envPath) { Copy-Item $envPath "$envPath.bak" -Force }
  $updates = @{
    "GEMINI_API_KEY" = $geminiBox.Text.Trim()
    "TWITCH_CLIENT_ID" = $twitchIdBox.Text.Trim()
    "TWITCH_CLIENT_SECRET" = $twitchSecBox.Text.Trim()
    "YOUTUBE_CLIENT_ID" = $ytIdBox.Text.Trim()
    "YOUTUBE_CLIENT_SECRET" = $ytSecBox.Text.Trim()
  }
  $out = New-Object System.Collections.Generic.List[string]
  $seen = @{}
  if (Test-Path $envPath) {
    foreach ($line in (Get-Content $envPath)) {
      $t = $line.Trim()
      $idx = $t.IndexOf("=")
      if (-not $t.StartsWith("#") -and $idx -gt 0) {
        $k = $t.Substring(0, $idx).Trim()
        if ($updates.ContainsKey($k)) {
          $out.Add("$k=$($updates[$k])")
          $seen[$k] = $true
          continue
        }
      }
      $out.Add($line)
    }
  }
  foreach ($k in $updates.Keys) {
    if (-not $seen.ContainsKey($k)) { $out.Add("$k=$($updates[$k])") }
  }
  Set-Content -Path $envPath -Value $out -Encoding UTF8
  [System.Windows.Forms.MessageBox]::Show("Saved .env successfully (backup created at .env.bak). Start or restart Bruiser AI to apply.", "Bruiser AI Setup")
  $form.Close()
})
$form.Controls.Add($saveBtn)

[void]$form.ShowDialog()
