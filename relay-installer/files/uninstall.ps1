# Removes Aethernal.net Relay from this PC (run through Uninstall.cmd): the scheduled task, the addon,
# this PC's key and %LOCALAPPDATA%\AethernalRelay.
# What the game saved is kept. Installing again creates a new key to send.
$Dir = Join-Path $env:LOCALAPPDATA 'AethernalRelay'
$TaskName = 'Aethernal.net Relay Sync'

Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
# The copy that keeps running while WoW is open; stopping the task leaves it open.
try {
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -OperationTimeoutSec 20 |
    Where-Object { "$($_.CommandLine)".Contains("$Dir\sync.ps1") } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
} catch { } # Windows can't list what's running: carry on without

# The game folder from the install, plus the registry entry in case that file is gone.
$wows = @()
if (Test-Path "$Dir\wow.txt") { $wows += (Get-Content "$Dir\wow.txt" -Raw).Trim() }
$reg = Get-ItemProperty 'HKLM:\SOFTWARE\WOW6432Node\Blizzard Entertainment\World of Warcraft' -ErrorAction SilentlyContinue
if ($reg.InstallPath) { $wows += Split-Path $reg.InstallPath.TrimEnd('\') }
foreach ($wow in $wows | Select-Object -Unique) {
  foreach ($game in '_retail_', '_forever_') {
    $addon = Join-Path $wow "$game\Interface\AddOns\AethernalRelay"
    if (-not (Test-Path $addon)) { continue }
    # An older version linked the folder: remove just the link, never what it points to.
    $item = Get-Item $addon -Force
    if ($item.LinkType) { $item.Delete() } else { Remove-Item $addon -Recurse -Force }
    Write-Host "Addon removed from $game"
  }
}

Add-Type -AssemblyName System.Core
# A key made when this tool was called Aethernal Played still has that name.
foreach ($name in 'AethernalRelay', 'AethernalPlayed') {
  if ([Security.Cryptography.CngKey]::Exists($name)) { [Security.Cryptography.CngKey]::Open($name).Delete() }
}
Remove-Item $Dir -Recurse -Force -ErrorAction SilentlyContinue
Write-Host 'Aethernal.net Relay removed. What WoW saved was kept.'
