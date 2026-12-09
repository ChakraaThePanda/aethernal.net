# Sets up automatic /played uploads on this PC:
#  - links the AethernalPlayed addon into each WoW game folder (a junction, so updates in the repo
#    reach the game without copying), and
#  - adds a hidden scheduled task that runs sync.mjs every 5 minutes while you're signed in.
# Run again any time; it replaces what it set up before. Undo with uninstall.ps1.
# Pass -WowDir when the game isn't in D:\Games\World of Warcraft (with npm: npm run played:install -- -WowDir "...").
param([string]$WowDir = 'D:\Games\World of Warcraft')
$ErrorActionPreference = 'Stop'

# A trailing backslash would break the quoting in the task's command line.
$WowDir = $WowDir.TrimEnd('\')
$repo = (Resolve-Path "$PSScriptRoot\..\..").Path
$addon = Join-Path $repo 'addon\AethernalPlayed'
$linked = 0
foreach ($flavor in '_retail_', '_forever_') {
  $addons = Join-Path $WowDir "$flavor\Interface\AddOns"
  if (-not (Test-Path $addons)) { continue }
  $link = Join-Path $addons 'AethernalPlayed'
  if (Test-Path $link) { (Get-Item $link).Delete() }
  New-Item -ItemType Junction -Path $link -Target $addon | Out-Null
  Write-Host "Addon linked into $flavor"
  $linked++
}
if (-not $linked) { throw "No WoW game folders found in $WowDir. Pass the right one with -WowDir." }

$node = (Get-Command node).Source
$gh = (Get-Command gh).Source
$script = Join-Path $repo 'scripts\played\sync.mjs'
$action = New-ScheduledTaskAction -Execute 'conhost.exe' `
  -Argument "--headless `"$node`" `"$script`" --wow `"$WowDir`" --gh `"$gh`"" -WorkingDirectory $repo
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 5)
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 2)
Register-ScheduledTask -TaskName 'Aethernal Played Sync' -Action $action -Trigger $trigger `
  -Settings $settings -Description 'Uploads WoW /played times to aethernal.net.' -Force | Out-Null
Write-Host 'Scheduled task "Aethernal Played Sync" installed (every 5 minutes).'
