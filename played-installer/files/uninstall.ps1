# Removes Aethernal Played from this PC (run through Uninstall.cmd): the scheduled task, the addon,
# this PC's key and %LOCALAPPDATA%\AethernalPlayed. Also cleans up the older version of this tool.
# The /played times the game saved are kept. Installing again creates a new key to send.
$Dir = Join-Path $env:LOCALAPPDATA 'AethernalPlayed'

Unregister-ScheduledTask -TaskName 'Aethernal Played Sync' -Confirm:$false -ErrorAction SilentlyContinue

# The game folder from the install, plus the registry entry in case that file is gone.
$wows = @()
if (Test-Path "$Dir\wow.txt") { $wows += (Get-Content "$Dir\wow.txt" -Raw).Trim() }
$reg = Get-ItemProperty 'HKLM:\SOFTWARE\WOW6432Node\Blizzard Entertainment\World of Warcraft' -ErrorAction SilentlyContinue
if ($reg.InstallPath) { $wows += Split-Path $reg.InstallPath.TrimEnd('\') }
foreach ($wow in $wows | Select-Object -Unique) {
  foreach ($game in '_retail_', '_forever_') {
    $addon = Join-Path $wow "$game\Interface\AddOns\AethernalPlayed"
    if (-not (Test-Path $addon)) { continue }
    # The older version linked the folder: remove just the link, never what it points to.
    $item = Get-Item $addon -Force
    if ($item.LinkType) { $item.Delete() } else { Remove-Item $addon -Recurse -Force }
    Write-Host "Addon removed from $game"
  }
}

Add-Type -AssemblyName System.Core
if ([Security.Cryptography.CngKey]::Exists('AethernalPlayed')) {
  [Security.Cryptography.CngKey]::Open('AethernalPlayed').Delete()
}
Remove-Item $Dir -Recurse -Force -ErrorAction SilentlyContinue
Write-Host 'Aethernal Played removed. Your saved play times in WoW were kept.'
