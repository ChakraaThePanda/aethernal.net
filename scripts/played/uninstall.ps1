# Removes what install.ps1 set up: the scheduled task and the addon links. The saved times stay.
param([string]$WowDir = 'D:\Games\World of Warcraft')
Unregister-ScheduledTask -TaskName 'Aethernal Played Sync' -Confirm:$false -ErrorAction SilentlyContinue
foreach ($flavor in '_retail_', '_forever_') {
  $link = Join-Path $WowDir "$flavor\Interface\AddOns\AethernalPlayed"
  if (Test-Path $link) { (Get-Item $link).Delete() }
}
Write-Host 'Aethernal Played Sync removed.'
