# Aethernal.net Relay: sends this PC's /played times (and money and profession cooldowns, for
# players who share them) to aethernal.net. A hidden scheduled task (set up by install.ps1) runs it
# every 5 minutes. While WoW is open it stays running instead, to send within seconds of a logout or
# a /reload (at most every 5 minutes: the relay takes 250 messages a day) and of the game closing. It
# sends when anything changed, and every 6 hours anyway: the relay
# only keeps messages for 12 hours, and an upload sent before the key was listed on the site didn't
# count.
#
# Each upload is signed with this PC's own key, which Windows keeps in its key store and never lets
# out. The site only accepts uploads signed by a key listed next to the owner's name, and only for
# that owner's characters, so nothing secret is needed anywhere.
#
#   sync.ps1             send if anything changed, and keep at it while WoW is open
#   sync.ps1 -PublicKey  create this PC's key if needed and print its public half
param([switch]$PublicKey)
$ErrorActionPreference = 'Stop'

# Public message relay the site reads from (scripts/relay.mjs uses the same topic).
$Topic = 'https://ntfy.sh/aethernal-relay-f2a58ba9e3'
$KeyName = 'AethernalRelay'
$OldKeyName = 'AethernalPlayed' # from before the rename: Windows can't rename a key, so it stays in use
$Dir = Join-Path $env:LOCALAPPDATA 'AethernalRelay'
$LastFile = Join-Path $Dir 'last-sent.txt'
$LogFile = Join-Path $Dir 'sync.log'
# Game folders, and the section of the site their characters show in.
$Flavors = @{ '_retail_' = 'modern'; '_forever_' = 'forever' }

Add-Type -AssemblyName System.Core
$Cng = [Security.Cryptography.CngKey]

function Get-SigningKey {
  foreach ($name in $KeyName, $OldKeyName) { if ($Cng::Exists($name)) { return $Cng::Open($name) } }
  # Saved under this Windows account; Windows refuses to export the private half.
  $Cng::Create([Security.Cryptography.CngAlgorithm]::ECDsaP256, $KeyName,
    (New-Object Security.Cryptography.CngKeyCreationParameters))
}

# The public half: the key's two 32-byte coordinates, after the 8-byte blob header.
function Get-PublicKey($key) {
  [Convert]::ToBase64String($key.Export([Security.Cryptography.CngKeyBlobFormat]::EccPublicBlob), 8, 64)
}

function Write-Log($message) {
  $line = "$((Get-Date).ToString('yyyy-MM-dd HH:mm:ss')) $message"
  # Keep the log short: the last 200 lines.
  @(Get-Content $LogFile -ErrorAction SilentlyContinue) + $line | Select-Object -Last 200 |
    Set-Content $LogFile -Encoding UTF8
}

# One whole-number field of a saved character, or null when it isn't there.
function Get-Field($match, $name) {
  $f = [regex]::Match($match.Groups[2].Value, '\["' + $name + '"\]\s*=\s*(\d+)')
  if ($f.Success) { $f.Groups[1].Value } else { 'null' }
}

# One text field of a saved character as a JSON string, or null when it isn't there. The addon
# keeps quotes and backslashes out of it, so it needs no escaping.
function Get-Text($match, $name) {
  $f = [regex]::Match($match.Groups[2].Value, '\["' + $name + '"\]\s*=\s*"([^"\\]*)"')
  if ($f.Success) { '"' + $f.Groups[1].Value + '"' } else { 'null' }
}

# Newest details per character, across every account folder of every game folder.
function Get-PlayedTimes($wow) {
  $best = @{}
  foreach ($folder in $Flavors.Keys) {
    $game = $Flavors[$folder]
    $accounts = Get-ChildItem (Join-Path $wow "$folder\WTF\Account") -Directory -ErrorAction SilentlyContinue
    foreach ($account in $accounts) {
      $file = Join-Path $account.FullName 'SavedVariables\AethernalRelay.lua'
      if (-not (Test-Path $file)) { continue }
      # The game writes each character as  ["Player-..."] = { ["field"] = value, ... },  in UTF-8
      # (cooldown names can have accents).
      $text = Get-Content $file -Raw -Encoding UTF8
      foreach ($m in [regex]::Matches($text, '\["(Player-[\w-]+)"\]\s*=\s*\{([^{}]*)\}')) {
        $updated = [regex]::Match($m.Groups[2].Value, '\["updated"\]\s*=\s*(\d+)')
        if (-not $updated.Success) { continue }
        $id = "${game}:$($m.Groups[1].Value)"
        $u = [long]$updated.Groups[1].Value
        if (-not $best[$id] -or $best[$id][3] -lt $u) {
          # Time played, money and cooldowns are each left out (null) when the player doesn't share them.
          $best[$id] = @($game, $m.Groups[1].Value, (Get-Field $m 'played'), $u, (Get-Field $m 'money'),
            (Get-Text $m 'cooldowns'))
        }
      }
    }
  }
  # As compact JSON rows, [game, guid, played seconds, updated, money in copper, cooldowns], in a
  # fixed order.
  $best.Keys | Sort-Object | ForEach-Object { '["{0}","{1}",{2},{3},{4},{5}]' -f $best[$_] }
}

# The rows split into uploads that stay under the relay's 4 KB message size, key and signature
# included (each quote is sent escaped, so it counts twice).
function Split-Rows($rows) {
  $batches = New-Object Collections.Generic.List[object]
  $batch = @(); $size = 0
  foreach ($row in $rows) {
    $bytes = [Text.Encoding]::UTF8.GetByteCount($row) + ($row.Split('"').Count - 1) + 1
    if ($batch.Count -and $size + $bytes -gt 3000) { $batches.Add($batch); $batch = @(); $size = 0 }
    $batch += $row; $size += $bytes
  }
  if ($batch.Count) { $batches.Add($batch) }
  , $batches
}

function Test-Playing { [bool](Get-Process -Name 'Wow' -ErrorAction SilentlyContinue) }

# Changes whenever the game writes one of the files Get-PlayedTimes reads.
function Get-SaveStamp($wow) {
  $files = $Flavors.Keys | Sort-Object | ForEach-Object {
    Get-Item (Join-Path $wow "$_\WTF\Account\*\SavedVariables\AethernalRelay.lua") -ErrorAction SilentlyContinue
  }
  @($files | ForEach-Object { "$($_.FullName) $($_.LastWriteTimeUtc.Ticks) $($_.Length)" }) -join '|'
}

# Sends the details if anything changed (or the last upload is getting old).
function Send-Details($wow) {
  $rows = @(Get-PlayedTimes $wow)
  $chars = $rows -join ','
  $last = Get-Item $LastFile -ErrorAction SilentlyContinue
  if (-not $rows.Count -or ($last -and $last.LastWriteTime -gt (Get-Date).AddHours(-6) -and
      $chars -eq (Get-Content $LastFile -Raw -Encoding UTF8))) { return }

  $key = Get-SigningKey
  $signer = New-Object Security.Cryptography.ECDsaCng($key)
  $signer.HashAlgorithm = [Security.Cryptography.CngAlgorithm]::Sha256
  $now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
  foreach ($batch in (Split-Rows $rows)) {
    $data = '{"sent":' + $now + ',"chars":[' + ($batch -join ',') + ']}'
    $sig = [Convert]::ToBase64String($signer.SignData([Text.Encoding]::UTF8.GetBytes($data)))
    $body = '{"key":"' + (Get-PublicKey $key) + '","sig":"' + $sig + '","data":"' + $data.Replace('"', '\"') + '"}'
    Invoke-RestMethod -Method Post -Uri $Topic -Body ([Text.Encoding]::UTF8.GetBytes($body)) -TimeoutSec 30 | Out-Null
  }
  Set-Content $LastFile $chars -NoNewline -Encoding UTF8
  Write-Log "Sent details for $($rows.Count) character(s)."
}

New-Item -ItemType Directory -Force $Dir | Out-Null
if ($PublicKey) { return Get-PublicKey (Get-SigningKey) }

# Only one copy at a time, and the newest wins: Windows only starts another once it has given up on
# the last one, which can still be open (and stuck).
try {
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -OperationTimeoutSec 20 |
    Where-Object { $_.ProcessId -ne $PID -and "$($_.CommandLine)".Contains("$Dir\sync.ps1") } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
} catch { } # Windows can't list what's running: carry on without

[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
do {
  # Checked before sending, so there's always one more send after the game has closed.
  $playing = Test-Playing
  $failed = $false
  try {
    $wow = (Get-Content (Join-Path $Dir 'wow.txt') -Raw).Trim()
    $stamp = Get-SaveStamp $wow
    Send-Details $wow
  } catch {
    Write-Log "Failed: $($_.Exception.Message)"
    $failed = $true
  }
  if ($playing) {
    # Until the game closes, or saves once 5 minutes have passed since the last try. A failed send is
    # tried again then too, and an old upload is renewed.
    $next = (Get-Date).AddMinutes(5)
    $renew = (Get-Date).AddHours(1)
    do { Start-Sleep -Seconds 2 }
    while ((Test-Playing) -and ((Get-Date) -lt $next -or
        (-not $failed -and (Get-Date) -lt $renew -and $stamp -eq (Get-SaveStamp $wow))))
  }
} while ($playing)
if ($failed) { exit 1 }
