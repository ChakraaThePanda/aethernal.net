# Removes Aethernal.net Relay from this PC (run through Uninstall.cmd): the scheduled task, the addon,
# this PC's key and %LOCALAPPDATA%\AethernalRelay. Also cleans up older versions of this tool,
# including everything named AethernalPlayed, what it was called at first.
# What the game saved is kept. Installing again creates a new key to send.
$Names = 'AethernalRelay', 'AethernalPlayed'
$Dirs = $Names | ForEach-Object { Join-Path $env:LOCALAPPDATA $_ }

foreach ($task in 'Aethernal.net Relay Sync', 'Aethernal Played Sync') {
  Stop-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $task -Confirm:$false -ErrorAction SilentlyContinue
}
# The copy that keeps running while WoW is open; stopping the task leaves it open.
try {
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -OperationTimeoutSec 20 |
    Where-Object { $line = "$($_.CommandLine)"; $Dirs | Where-Object { $line.Contains("$_\sync.ps1") } } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
} catch { } # Windows can't list what's running: carry on without

# The game folder from the install, plus the registry entry in case that file is gone.
$wows = @()
foreach ($dir in $Dirs) {
  if (Test-Path "$dir\wow.txt") { $wows += (Get-Content "$dir\wow.txt" -Raw).Trim() }
}
$reg = Get-ItemProperty 'HKLM:\SOFTWARE\WOW6432Node\Blizzard Entertainment\World of Warcraft' -ErrorAction SilentlyContinue
if ($reg.InstallPath) { $wows += Split-Path $reg.InstallPath.TrimEnd('\') }
foreach ($wow in $wows | Select-Object -Unique) {
  foreach ($game in '_retail_', '_forever_') {
    foreach ($name in $Names) {
      $addon = Join-Path $wow "$game\Interface\AddOns\$name"
      if (-not (Test-Path $addon)) { continue }
      # The older version linked the folder: remove just the link, never what it points to.
      $item = Get-Item $addon -Force
      if ($item.LinkType) { $item.Delete() } else { Remove-Item $addon -Recurse -Force }
      Write-Host "Addon removed from $game"
    }
  }
}

Add-Type -AssemblyName System.Core
foreach ($name in $Names) {
  if ([Security.Cryptography.CngKey]::Exists($name)) { [Security.Cryptography.CngKey]::Open($name).Delete() }
}
Remove-Item $Dirs -Recurse -Force -ErrorAction SilentlyContinue
Write-Host 'Aethernal.net Relay removed. What WoW saved was kept.'
