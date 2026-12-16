# Haesigye PC agent (BAZ attendance pilot).
# 1) Clock-out candidates: reads shutdown / restart / logoff / sleep times from the Windows System
#    event log and reports them. Nothing is final until the employee confirms it in the Haesigye app.
# 2) Automatic clock-in: once a day, when this PC is unlocked and somebody has just used it, asks
#    Haesigye to clock in. The server decides (registered company internet, 06:00 or later, first of
#    the day) and uses its own time. Being merely powered on is not enough: PCs wake up by themselves.
#    It also sends how long this PC has been in use without a 4 hour break, so that working through
#    the night is not taken for a new day.
# Sends only event kind + time, that duration, the agent version and the PC token. No file names, window titles, keystrokes or location.
# Keep this file ASCII only (Windows PowerShell 5.1 reads BOM-less UTF-8 as ANSI).
#
#   agent.ps1            run in background: report now, then every 30 minutes; watch for clock-in
#   agent.ps1 -Once      report once, try to clock in once, and exit
#   agent.ps1 -Install   add to Startup folder, start in background, report once
#   agent.ps1 -Uninstall remove from Startup folder and stop
#   -Dir <folder>        use another folder for config/state (testing)

param([switch]$Install, [switch]$Uninstall, [switch]$Once, [string]$Dir = (Join-Path $env:LOCALAPPDATA 'Haesigye'))

$ErrorActionPreference = 'Stop'
$version = '2026121701'   # same number as app.mjs / index.html
$dir = $Dir
$cfgFile = Join-Path $dir 'config.json'
$stateFile = Join-Path $dir 'last-sent.txt'
$useFile = Join-Path $dir 'use.txt'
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
    $info = @{ version = $version; watch = [bool]$canWatch; clockFailed = [bool]$clockFailed }
    $body = @{ p_token = $cfg.token; p_events = [object[]]$chunk; p_info = $info } | ConvertTo-Json -Depth 4 -Compress
    $r = Invoke-RestMethod -Method Post -Uri $uri -Headers $headers -ContentType 'application/json' -Body $body -TimeoutSec 30
    $sent += [int]$r.accepted
  }
  if ($signals.Count -gt 0) { Set-Content -Path $stateFile -Value $signals[-1].at -Encoding ASCII }
  Write-Log ("found " + $signals.Count + ", new " + $sent)
  return @{ found = $signals.Count; accepted = $sent }
}

# In use = local (not remote desktop) session, unlocked, keyboard/mouse used within the last 5 minutes.
# If Windows does not allow this check (locked-down PC), automatic clock-in is off and reports go on.
$canWatch = $false
try {
  Add-Type -ErrorAction Stop -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class HaesigyePresence {
  [StructLayout(LayoutKind.Sequential)] struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LASTINPUTINFO p);
  [DllImport("kernel32.dll")] static extern uint GetTickCount();
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
  [DllImport("wtsapi32.dll", CharSet = CharSet.Unicode)] static extern bool WTSQuerySessionInformationW(IntPtr server, int session, int infoClass, out IntPtr buffer, out int bytes);
  [DllImport("wtsapi32.dll")] static extern void WTSFreeMemory(IntPtr p);
  public static double IdleSeconds() {
    LASTINPUTINFO i = new LASTINPUTINFO(); i.cbSize = 8;
    if (!GetLastInputInfo(ref i)) return double.MaxValue;
    return unchecked(GetTickCount() - i.dwTime) / 1000.0;
  }
  public static bool Remote() { return GetSystemMetrics(0x1000) != 0; }
  // WTSSessionInfoEx (25), current session (-1): SessionFlags at offset 16, 1 = unlocked. Anything else counts as locked.
  public static bool Unlocked() {
    IntPtr b; int n;
    if (!WTSQuerySessionInformationW(IntPtr.Zero, -1, 25, out b, out n)) return false;
    try { return n >= 20 && Marshal.ReadInt32(b, 16) == 1; } finally { WTSFreeMemory(b); }
  }
}
'@
  $canWatch = $true
} catch { Write-Log ('automatic clock-in off: ' + $_.Exception.Message) }

function Test-InUse {
  return ($canWatch -and -not [HaesigyePresence]::Remote() -and [HaesigyePresence]::Unlocked() -and [HaesigyePresence]::IdleSeconds() -le 300)
}

# Continuous use: from the first input after a break of 4 hours or more, to the last input.
# Kept in a file so that sleep, shutdown and agent restarts count as breaks by their real length.
$use = $null
$clockFailed = $false   # last clock-in call did not reach the server; told in the next report
function Update-Use([datetime]$now) {
  if (-not $canWatch) { return }
  $idle = [HaesigyePresence]::IdleSeconds()
  if ($idle -gt 864000) { return }
  $at = $now.AddSeconds(-$idle)
  $style = [Globalization.DateTimeStyles]::RoundtripKind
  if ($null -eq $script:use) {
    try {
      $t = @(Get-Content $useFile -ErrorAction Stop)
      $script:use = @{ start = [datetime]::Parse($t[0], $null, $style); last = [datetime]::Parse($t[1], $null, $style); saved = [datetime]::MinValue }
    } catch { $script:use = @{ start = $at; last = $at; saved = [datetime]::MinValue } }
  }
  $u = $script:use
  if ($u.last -gt $now.AddMinutes(5)) { $u.last = $at; if ($u.start -gt $at) { $u.start = $at } }   # PC clock was set back
  if (($at - $u.last).TotalHours -ge 4) { $u.start = $at; $u.saved = [datetime]::MinValue }
  if ($at -gt $u.last) { $u.last = $at }
  if (($u.last - $u.saved).TotalSeconds -ge 60) {
    try { Set-Content -Path $useFile -Value @($u.start.ToString('o'), $u.last.ToString('o')) -Encoding ASCII; $u.saved = $u.last } catch {}
  }
}

function Send-ClockIn([datetime]$now) {
  $headers = @{ apikey = $cfg.key; Authorization = 'Bearer ' + $cfg.key }
  $used = [int][Math]::Min([Math]::Max(($now - $script:use.start).TotalSeconds, 0), 2000000000)
  $body = @{ p_token = $cfg.token; p_used_seconds = $used } | ConvertTo-Json -Compress
  return Invoke-RestMethod -Method Post -Uri ($cfg.url.TrimEnd('/') + '/rest/v1/rpc/hs_pc_clock_in') -Headers $headers -ContentType 'application/json' -Body $body -TimeoutSec 30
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
  Stop-Others   # first, so that an old agent cannot remove the new shortcut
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
    if (-not $canWatch) { Write-Host 'NOTE: automatic clock-in does not work on this PC (Windows policy). Please clock in with the Haesigye app.' }
  } catch {
    if (Test-Revoked $_) { Write-Host 'This PC link is no longer valid. Connect again in the Haesigye app.'; exit 1 }
    Write-Host ('Could not reach Haesigye now (' + $_.Exception.Message + '). It will retry in the background.')
  }
  Start-Process -FilePath $s.TargetPath -ArgumentList $s.Arguments -WindowStyle Hidden
  exit 0
}

if ($Once) {
  Update-Use ([datetime]::UtcNow)
  $r = Send-Report
  Write-Host ('found ' + $r.found + ', newly sent ' + $r.accepted)
  if (Test-InUse) { Write-Host ('clock-in: ' + (Send-ClockIn ([datetime]::UtcNow)).result) } else { Write-Host 'clock-in: PC not in use' }
  exit 0
}

# Background loop: one instance only.
$mutex = New-Object System.Threading.Mutex($false, 'Local\HaesigyeAgent')
if (-not $mutex.WaitOne(0)) { exit 0 }
$nextReport = [datetime]::MinValue   # UTC
$nextClock = [datetime]::MinValue    # UTC
$doneDay = ''                        # Korean date the server last confirmed as clocked in
$lastResult = ''
while ($true) {
  $now = [datetime]::UtcNow
  try { Update-Use $now } catch {}
  try {
    # Clock-in goes first: a slow or failing report must not delay it.
    if ($doneDay -ne $now.AddHours(9).ToString('yyyy-MM-dd') -and $now -ge $nextClock -and (Test-InUse)) {
      $nextClock = $now.AddMinutes(1)
      $c = Send-ClockIn $now
      $clockFailed = $false
      if ($c.result -eq 'saved' -or $c.result -eq 'already') { $doneDay = [string]$c.day }
      if (($c.result + $c.day) -ne $lastResult) { Write-Log ('clock-in ' + $c.day + ': ' + $c.result); $lastResult = $c.result + $c.day }
    }
  } catch {
    if (Test-Revoked $_) { Write-Log 'link revoked; stopping'; if (Test-Path $link) { Remove-Item $link -Force }; break }
    $clockFailed = $true
    Write-Log ('clock-in failed: ' + $_.Exception.Message)
  }
  try {
    if ($now -ge $nextReport) { $nextReport = $now.AddMinutes(30); [void](Send-Report) }
  } catch {
    if (Test-Revoked $_) { Write-Log 'link revoked; stopping'; if (Test-Path $link) { Remove-Item $link -Force }; break }
    Write-Log ('send failed: ' + $_.Exception.Message)
  }
  Start-Sleep -Seconds 15
}
