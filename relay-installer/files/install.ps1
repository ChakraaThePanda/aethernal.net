# Installs Aethernal.net Relay on this PC (run through Install.cmd):
#  - copies the addon into each WoW game folder,
#  - copies sync.ps1 to %LOCALAPPDATA%\AethernalRelay and runs it every 5 minutes from a hidden
#    scheduled task (it stays running while WoW is open, to send as soon as the game closes),
#  - creates this PC's key and shows the public half to send to Pat.
# Running it again updates everything and keeps the same key. Uninstall.cmd undoes it.
# The tool was first called Aethernal Played. Updating from it carries over what the game saved
# (settings included) and keeps using the same key.
$ErrorActionPreference = 'Stop'
$Dir = Join-Path $env:LOCALAPPDATA 'AethernalRelay'
$OldDir = Join-Path $env:LOCALAPPDATA 'AethernalPlayed'
$TaskName = 'Aethernal.net Relay Sync'
$OldTaskName = 'Aethernal Played Sync'
$Games = '_retail_', '_forever_'

function Test-WowFolder($path) {
  $path -and @($Games | Where-Object { Test-Path (Join-Path $path $_) }).Count -gt 0
}

# Where WoW is: the last install's answer, then the Battle.net registry entry, then the usual
# places, and finally ask.
function Find-Wow {
  $candidates = @()
  foreach ($saved in "$Dir\wow.txt", "$OldDir\wow.txt") {
    if (Test-Path $saved) { $candidates += (Get-Content $saved -Raw).Trim() }
  }
  $reg = Get-ItemProperty 'HKLM:\SOFTWARE\WOW6432Node\Blizzard Entertainment\World of Warcraft' -ErrorAction SilentlyContinue
  if ($reg.InstallPath) { $candidates += Split-Path $reg.InstallPath.TrimEnd('\') }
  foreach ($drive in Get-PSDrive -PSProvider FileSystem) {
    $candidates += "$($drive.Root)Program Files (x86)\World of Warcraft", "$($drive.Root)Program Files\World of Warcraft",
      "$($drive.Root)World of Warcraft", "$($drive.Root)Games\World of Warcraft"
  }
  foreach ($path in $candidates) { if (Test-WowFolder $path) { return $path.TrimEnd('\') } }

  Add-Type -AssemblyName System.Windows.Forms
  $dialog = New-Object System.Windows.Forms.FolderBrowserDialog
  $dialog.Description = 'Where is World of Warcraft installed? Pick the "World of Warcraft" folder.'
  while ($dialog.ShowDialog() -eq 'OK') {
    if (Test-WowFolder $dialog.SelectedPath) { return $dialog.SelectedPath.TrimEnd('\') }
    $dialog.Description = 'That folder has no _retail_ or _forever_ folder in it. Pick the "World of Warcraft" folder.'
  }
  throw 'World of Warcraft was not found, so nothing was installed.'
}

# Removes an addon folder. An older version of this tool linked the folder instead: a link is
# removed on its own, without touching what it points to.
function Remove-Addon($path) {
  if (-not (Test-Path $path)) { return }
  $item = Get-Item $path -Force
  if ($item.LinkType) { $item.Delete() } else { Remove-Item $path -Recurse -Force }
}

# What the game saved under the old name, copied to the new one. The old file is left alone. While the
# old addon is still installed (an update that didn't finish) its file is the one to trust.
function Copy-OldSaves($gameDir) {
  foreach ($old in Get-Item "$gameDir\WTF\Account\*\SavedVariables\AethernalPlayed.lua" -ErrorAction SilentlyContinue) {
    $new = Join-Path $old.DirectoryName 'AethernalRelay.lua'
    if ((Test-Path -LiteralPath $new) -and -not (Test-Path "$gameDir\Interface\AddOns\AethernalPlayed")) { continue }
    $text = [IO.File]::ReadAllText($old.FullName) -replace '(?m)^AethernalPlayed(DB|Settings)\b', 'AethernalRelay$1'
    [IO.File]::WriteAllText($new, $text) # UTF-8 without a BOM, as the game writes it
  }
}

$wow = Find-Wow
Write-Host "World of Warcraft found in $wow"
# The game writes what it saved when it closes, so the old name's data is only complete after that.
$updating = $Games | Where-Object { Test-Path "$wow\$_\Interface\AddOns\AethernalPlayed" }
while ($updating -and (Get-Process -Name 'Wow' -ErrorAction SilentlyContinue)) {
  Read-Host 'Please close World of Warcraft, then press Enter to continue' | Out-Null
}
New-Item -ItemType Directory -Force $Dir | Out-Null

# The addon, copied into each game folder in place of any older version.
foreach ($game in $Games) {
  $addons = Join-Path $wow "$game\Interface\AddOns"
  if (-not (Test-Path (Join-Path $wow $game))) { continue }
  New-Item -ItemType Directory -Force $addons | Out-Null
  Remove-Addon (Join-Path $addons 'AethernalRelay')
  try { Copy-Item (Join-Path $PSScriptRoot 'AethernalRelay') $addons -Recurse }
  catch { throw "Could not copy the addon into $addons. Right-click Install.cmd and choose Run as administrator." }
  Copy-OldSaves (Join-Path $wow $game)
  Remove-Addon (Join-Path $addons 'AethernalPlayed')
  Write-Host "Addon installed in $game"
}

# The sync script and its settings. A copy still running (it does while WoW is open) is closed first,
# so the new one takes over; stopping the task leaves it open. The upload record goes too, and so does
# the folder from before the rename.
foreach ($name in $TaskName, $OldTaskName) { Stop-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue }
try {
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -OperationTimeoutSec 20 |
    Where-Object { "$($_.CommandLine)".Contains("$Dir\sync.ps1") -or "$($_.CommandLine)".Contains("$OldDir\sync.ps1") } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
} catch { } # Windows can't list what's running: carry on without
Copy-Item (Join-Path $PSScriptRoot 'sync.ps1') $Dir -Force
Unblock-File (Join-Path $Dir 'sync.ps1')
Set-Content (Join-Path $Dir 'wow.txt') $wow -Encoding UTF8
Remove-Item (Join-Path $Dir 'last-upload.json'), (Join-Path $Dir 'last-sent.txt') -ErrorAction SilentlyContinue
Remove-Item $OldDir -Recurse -Force -ErrorAction SilentlyContinue

# This PC's key, made now so the background task never races to create it.
$sync = Join-Path $Dir 'sync.ps1'
$key = & $sync -PublicKey

# Every 5 minutes while signed in, with no window (conhost --headless). A run lasts as long as WoW is
# open. After an hour Windows gives up on it and starts another, which closes the old one and takes
# over, so one that got stuck never lasts.
$action = New-ScheduledTaskAction -Execute 'conhost.exe' `
  -Argument "--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$sync`""
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 5)
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 1)
# The task's name from before the rename goes, so there's only one.
Unregister-ScheduledTask -TaskName $OldTaskName -Confirm:$false -ErrorAction SilentlyContinue
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings `
  -Description 'Sends what you share from WoW (time played and more) to aethernal.net.' -Force | Out-Null
Start-ScheduledTask -TaskName $TaskName # the first upload, right away
Write-Host 'Background sync set up (every 5 minutes, and as soon as you close WoW).'

Set-Clipboard $key
Write-Host ''
Write-Host 'Your key (already copied, just paste it):' -ForegroundColor Cyan
Write-Host ''
Write-Host "  $key" -ForegroundColor Yellow
Write-Host ''
Write-Host 'Send it to Pat. Your play time shows on the site once it is added.'
Write-Host 'In game, what you share updates when you log out or type /reload.'
