# Haesigye PC agent (BAZ attendance pilot).
# Reads shutdown / restart / logoff / sleep times from the Windows System event log and
# reports them to Haesigye, which shows them as clock-out candidates. Nothing is final
# until the employee confirms the candidate in the Haesigye app.
# Sends only event kind + time. No file names, window titles, keystrokes or location.
# Keep this file ASCII only (Windows PowerShell 5.1 reads BOM-less UTF-8 as ANSI).
#
#   agent.ps1            run in background: report now, then every 30 minutes
#   agent.ps1 -Once      report once and exit
#   agent.ps1 -Install   add to Startup folder, start in background, report once
#   agent.ps1 -Uninstall remove from Startup folder and stop
#   -Dir <folder>        use another folder for config/state (testing)

param([switch]$Install, [switch]$Uninstall, [switch]$Once, [string]$Dir = (Join-Path $env:LOCALAPPDATA 'Haesigye'))

$ErrorActionPreference = 'Stop'
$dir = $Dir
$cfgFile = Join-Path $dir 'config.json'
$stateFile = Join-Path $dir 'last-sent.txt'
$logFile = Join-Path $dir 'agent.log'
$link = Join-Path ([Environment]::GetFolderPath('Startup')) 'Haesigye.lnk'
$self = Join-Path $dir 'agent.ps1'

function Write-Log([string]$text) {
  $line = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss') + ' ' + $text
  try {
    $old = @()
    if (Test-Path $logFile) { $old = @(Get-Content $logFile -Tail 200) }
    Set-Content -Path $logFile -Value ($old + $line) -Encoding ASCII
  } catch {}
}

function Stop-Others {
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -like '*Haesigye\agent.ps1*' -and $_.CommandLine -notlike '*-Install*' -and $_.CommandLine -notlike '*-Once*' } |
    ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force } catch {} }
}

if ($Uninstall) {
  if (Test-Path $link) { Remove-Item $link -Force }
  Stop-Others
  Write-Host 'Haesigye PC agent removed from Startup. You can delete' $dir
  exit 0
}

$cfg = Get-Content $cfgFile -Raw | ConvertFrom-Json
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

# Event IDs (System log, readable without admin rights):
#   6006 EventLog stopped  -> clean shutdown or restart (restart if 6005 "log started" follows within 10 minutes)
#   7002 Winlogon user logoff
#   42   Kernel-Power entering sleep / hibernate
function Get-Signals([datetime]$since) {
  $events = @(Get-WinEvent -FilterHashtable @{ LogName = 'System'; Id = 6005, 6006, 7002, 42; StartTime = $since } -ErrorAction SilentlyContinue)
  $starts = @($events | Where-Object { $_.Id -eq 6005 } | ForEach-Object { $_.TimeCreated })
  $out = @()
  foreach ($e in $events) {
    $kind = $null
    if ($e.Id -eq 6006) {
      $kind = 'shutdown'
      foreach ($s in $starts) { if ($s -gt $e.TimeCreated -and $s -le $e.TimeCreated.AddMinutes(10)) { $kind = 'restart' } }
    } elseif ($e.Id -eq 7002) { $kind = 'logoff' }
    elseif ($e.Id -eq 42) { $kind = 'sleep' }
    if ($kind) { $out += [pscustomobject]@{ kind = $kind; at = $e.TimeCreated.ToUniversalTime().ToString('o') } }
  }
  return $out | Sort-Object at
}

function Send-Report {
  $since = (Get-Date).AddDays(-14)
  if (Test-Path $stateFile) {
    try { $since = [datetime]::Parse((Get-Content $stateFile -Raw).Trim()).ToLocalTime().AddMinutes(-1) } catch {}
    if ($since -lt (Get-Date).AddDays(-14)) { $since = (Get-Date).AddDays(-14) }
  }
  $signals = @(Get-Signals $since)
  $headers = @{ apikey = $cfg.key; Authorization = 'Bearer ' + $cfg.key }
  $uri = $cfg.url.TrimEnd('/') + '/rest/v1/rpc/hs_pc_report'
  $sent = 0
  for ($i = 0; $i -lt [Math]::Max($signals.Count, 1); $i += 200) {
    $chunk = @($signals | Select-Object -Skip $i -First 200)
    $body = @{ p_token = $cfg.token; p_events = $chunk } | ConvertTo-Json -Depth 4 -Compress
    if ($chunk.Count -eq 0) { $body = '{"p_token":"' + $cfg.token + '","p_events":[]}' }
    $r = Invoke-RestMethod -Method Post -Uri $uri -Headers $headers -ContentType 'application/json' -Body $body -TimeoutSec 30
    $sent += [int]$r.accepted
  }
  if ($signals.Count -gt 0) { Set-Content -Path $stateFile -Value $signals[-1].at -Encoding ASCII }
  Write-Log ("found " + $signals.Count + ", new " + $sent)
  return @{ found = $signals.Count; accepted = $sent }
}

function Test-Revoked($err) {
  $text = ''
  try { $text = [string]$err.ErrorDetails.Message } catch {}
  if (-not $text) {
    try {
      $reader = New-Object System.IO.StreamReader($err.Exception.Response.GetResponseStream())
      $text = $reader.ReadToEnd()
    } catch {}
  }
  return ($text -match 'INVALID_TOKEN|NOT_APPROVED')
}

if ($Install) {
  $shell = New-Object -ComObject WScript.Shell
  $s = $shell.CreateShortcut($link)
  $s.TargetPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  $s.Arguments = '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $self + '"'
  $s.WorkingDirectory = $dir
  $s.WindowStyle = 7
  $s.Save()
  try {
    $r = Send-Report
    Write-Host ('Haesigye PC connected. Signals found: ' + $r.found + ', newly sent: ' + $r.accepted)
  } catch {
    if (Test-Revoked $_) { Write-Host 'This PC link is no longer valid. Connect again in the Haesigye app.'; exit 1 }
    Write-Host ('Could not reach Haesigye now (' + $_.Exception.Message + '). It will retry in the background.')
  }
  Stop-Others
  Start-Process -FilePath $s.TargetPath -ArgumentList $s.Arguments -WindowStyle Hidden
  exit 0
}

if ($Once) {
  $r = Send-Report
  Write-Host ('found ' + $r.found + ', newly sent ' + $r.accepted)
  exit 0
}

# Background loop: one instance only.
$mutex = New-Object System.Threading.Mutex($false, 'Local\HaesigyeAgent')
if (-not $mutex.WaitOne(0)) { exit 0 }
while ($true) {
  try { [void](Send-Report) }
  catch {
    if (Test-Revoked $_) { Write-Log 'link revoked; stopping'; if (Test-Path $link) { Remove-Item $link -Force }; break }
    Write-Log ('send failed: ' + $_.Exception.Message)
  }
  Start-Sleep -Seconds 1800
}
