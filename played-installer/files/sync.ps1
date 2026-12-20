# Aethernal.net Relay: sends this PC's /played times (and money and profession cooldowns, for
# players who share them) to aethernal.net. A hidden scheduled task (set up by install.ps1) runs it
# every 5 minutes. It sends when anything changed, and every 6 hours anyway: the relay only keeps
# messages for 12 hours, and an upload sent before the key was listed on the site didn't count.
#
# Each upload is signed with this PC's own key, which Windows keeps in its key store and never lets
# out. The site only accepts uploads signed by a key listed next to the owner's name, and only for
# that owner's characters, so nothing secret is needed anywhere.
#
#   sync.ps1             send if anything changed
#   sync.ps1 -PublicKey  create this PC's key if needed and print its public half
param([switch]$PublicKey)
$ErrorActionPreference = 'Stop'

# Public message relay the site reads from (scripts/played.mjs uses the same topic).
$Topic = 'https://ntfy.sh/aethernal-played-f2a58ba9e3'
$KeyName = 'AethernalPlayed'
$Dir = Join-Path $env:LOCALAPPDATA 'AethernalPlayed'
$LastFile = Join-Path $Dir 'last-sent.txt'
$LogFile = Join-Path $Dir 'sync.log'
# Game folders, and the section of the site their characters show in.
$Flavors = @{ '_retail_' = 'modern'; '_forever_' = 'forever' }

Add-Type -AssemblyName System.Core
$Cng = [Security.Cryptography.CngKey]

function Get-SigningKey {
  if ($Cng::Exists($KeyName)) { return $Cng::Open($KeyName) }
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
  Write-Host $line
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
      $file = Join-Path $account.FullName 'SavedVariables\AethernalPlayed.lua'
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

New-Item -ItemType Directory -Force $Dir | Out-Null
if ($PublicKey) { return Get-PublicKey (Get-SigningKey) }

try {
  $key = Get-SigningKey
  $wow = (Get-Content (Join-Path $Dir 'wow.txt') -Raw).Trim()
  $rows = @(Get-PlayedTimes $wow)
  $chars = $rows -join ','
  $last = Get-Item $LastFile -ErrorAction SilentlyContinue
  if (-not $rows.Count -or ($last -and $last.LastWriteTime -gt (Get-Date).AddHours(-6) -and
      $chars -eq (Get-Content $LastFile -Raw))) { return }

  $signer = New-Object Security.Cryptography.ECDsaCng($key)
  $signer.HashAlgorithm = [Security.Cryptography.CngAlgorithm]::Sha256
  $now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  foreach ($batch in (Split-Rows $rows)) {
    $data = '{"sent":' + $now + ',"chars":[' + ($batch -join ',') + ']}'
    $sig = [Convert]::ToBase64String($signer.SignData([Text.Encoding]::UTF8.GetBytes($data)))
    $body = '{"key":"' + (Get-PublicKey $key) + '","sig":"' + $sig + '","data":"' + $data.Replace('"', '\"') + '"}'
    Invoke-RestMethod -Method Post -Uri $Topic -Body ([Text.Encoding]::UTF8.GetBytes($body)) | Out-Null
  }
  Set-Content $LastFile $chars -NoNewline -Encoding ASCII
  Write-Log "Sent details for $($rows.Count) character(s)."
} catch {
  Write-Log "Failed: $($_.Exception.Message)"
  exit 1
}
