# TGP Staff Board - small local helper.
# PC app:   http://localhost:8771/  (only this computer)
# Phones:   http://<this PC's Wi-Fi address>:8772/  (shop Wi-Fi). Each assistant gets a personal link
#           (QR code in Settings) carrying a secret key, so the helper knows who is ticking a task.
# Data stays on this PC in the data folder: board.json (everything the PC saves) and
# phone-ops.jsonl (ticks and requests from phones; the PC app folds them into board.json).
# Started by "Open Staff Board.bat"; "Start with Windows.bat" makes it start hidden at log-in.

$ErrorActionPreference = 'Continue'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$port = 8771
$lanPort = 8772

$listeners = @()
try {
  $l4 = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $port)
  $l4.Start(); $listeners += $l4
} catch {
  Write-Host "The Staff Board helper is already running (port $port in use). This window can close."
  exit 0
}
try { $l6 = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::IPv6Loopback, $port); $l6.Start(); $listeners += $l6 } catch { }
$script:lanError = ''
try { $lan = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Any, $lanPort); $lan.Start(); $listeners += $lan }
catch { $script:lanError = $_.Exception.Message; Write-Host "Phone access (Wi-Fi) is off: $($script:lanError)" }

try { $Host.UI.RawUI.WindowTitle = 'Staff Board helper - keep open (minimized is fine)' } catch { }
Write-Host "TGP Staff Board helper is running at http://localhost:$port/"

$types = @{ '.html'='text/html; charset=utf-8'; '.js'='application/javascript; charset=utf-8'; '.json'='application/json; charset=utf-8';
            '.webmanifest'='application/manifest+json'; '.png'='image/png'; '.ico'='image/x-icon' }
$root = [IO.Path]::GetFullPath($here).TrimEnd('\', '/') + [IO.Path]::DirectorySeparatorChar
$dataDir = Join-Path $here 'data'
$bakDir = Join-Path $dataDir 'backup'
foreach ($d in @($dataDir, $bakDir)) { if (-not (Test-Path -LiteralPath $d)) { New-Item -ItemType Directory -Path $d | Out-Null } }
$boardFile = Join-Path $dataDir 'board.json'
$opsFile = Join-Path $dataDir 'phone-ops.jsonl'
$seqFile = Join-Path $dataDir 'phone-ops-seq.txt'
$keyFile = Join-Path $dataDir 'phone-keys.txt'
$utf8 = New-Object Text.UTF8Encoding $false
$reasons = @{ 200='OK'; 400='Bad Request'; 403='Forbidden'; 404='Not Found'; 405='Method Not Allowed'; 409='Conflict'; 413='Payload Too Large'; 500='Server Error' }

function New-Key { $b = New-Object byte[] 15; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); return ([Convert]::ToBase64String($b)).Replace('+', 'x').Replace('/', 'y').Replace('=', '') }
function Get-Keys {
  $h = @{}
  if (Test-Path -LiteralPath $keyFile) {
    foreach ($ln in [IO.File]::ReadAllLines($keyFile)) { $p = $ln.Split("`t"); if ($p.Length -eq 2 -and $p[0] -match '^s[a-z0-9]{1,14}$' -and $p[1].Length -ge 16) { $h[$p[0]] = $p[1] } }
  }
  return $h
}
function Save-Keys($h) { $lines = @(); foreach ($k in $h.Keys) { $lines += "$k`t$($h[$k])" }; [IO.File]::WriteAllText($keyFile, ($lines -join "`r`n"), $utf8) }

# When each phone last got the board (shown in Staff & settings).
$seenFile = Join-Path $dataDir 'phone-seen.txt'
$script:seen = @{}
if (Test-Path -LiteralPath $seenFile) { foreach ($ln in [IO.File]::ReadAllLines($seenFile)) { $p = $ln.Split("`t"); if ($p.Length -eq 2) { $script:seen[$p[0]] = $p[1] } } }
$script:seenSaved = [DateTime]::MinValue
function Save-Seen { if (((Get-Date) - $script:seenSaved).TotalSeconds -ge 30) { $script:seenSaved = Get-Date; try { [IO.File]::WriteAllText($seenFile, (($script:seen.Keys | ForEach-Object { "$_`t$($script:seen[$_])" }) -join "`r`n"), $utf8) } catch { } } }

function Get-LanIp {
  try {
    $cfg = Get-NetIPConfiguration -ErrorAction Stop | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up' } | Select-Object -First 1
    if ($cfg -and $cfg.IPv4Address) { return [string]($cfg.IPv4Address | Select-Object -First 1).IPAddress }
  } catch { }
  try {
    foreach ($a in [Net.Dns]::GetHostAddresses([Net.Dns]::GetHostName())) { $s = $a.ToString(); if ($a.AddressFamily -eq 'InterNetwork' -and -not $s.StartsWith('100.') -and -not $s.StartsWith('169.254.') -and -not $s.StartsWith('127.')) { return $s } }
  } catch { }
  return ''
}
$script:ipCache = ''; $script:ipAt = [DateTime]::MinValue
function Get-LanIpCached { if (((Get-Date) - $script:ipAt).TotalSeconds -ge 60) { $script:ipCache = Get-LanIp; $script:ipAt = Get-Date }; return $script:ipCache }

function Get-Rev($file) {
  if (-not (Test-Path -LiteralPath $file)) { return '0' }
  $sha = [Security.Cryptography.SHA1]::Create()
  try { return ([BitConverter]::ToString($sha.ComputeHash([IO.File]::ReadAllBytes($file)))).Replace('-', '').Substring(0, 16).ToLower() } finally { $sha.Dispose() }
}
function Send-Resp($ns, [int]$code, [string]$type, [byte[]]$bytes, $extra, [bool]$headOnly) {
  if ($null -eq $bytes) { $bytes = New-Object byte[] 0 }
  $sb = New-Object Text.StringBuilder
  [void]$sb.Append("HTTP/1.1 $code $($reasons[$code])`r`n")
  [void]$sb.Append("Content-Type: $type`r`nContent-Length: $($bytes.Length)`r`nCache-Control: no-store`r`nConnection: close`r`nX-Content-Type-Options: nosniff`r`n")
  if ($extra) { foreach ($k in $extra.Keys) { [void]$sb.Append("${k}: $($extra[$k])`r`n") } }
  [void]$sb.Append("`r`n")
  $hb = [Text.Encoding]::ASCII.GetBytes($sb.ToString())
  $ns.Write($hb, 0, $hb.Length)
  if (-not $headOnly -and $bytes.Length -gt 0) { $ns.Write($bytes, 0, $bytes.Length) }
  $ns.Flush()
}
function Send-Text($ns, [int]$code, [string]$json, $extra) { Send-Resp $ns $code 'application/json; charset=utf-8' ($utf8.GetBytes($json)) $extra $false }
function Send-Json($ns, [int]$code, $obj, $extra) { Send-Text $ns $code ($obj | ConvertTo-Json -Compress -Depth 5) $extra }
function Save-Atomic($file, [byte[]]$bytes) {
  $tmp = $file + '.tmp'
  [IO.File]::WriteAllBytes($tmp, $bytes)
  if (Test-Path -LiteralPath $file) { [IO.File]::Replace($tmp, $file, $file + '.bak') } else { [IO.File]::Move($tmp, $file) }
}
function Read-OpLines {
  if (-not (Test-Path -LiteralPath $opsFile)) { return @() }
  return @([IO.File]::ReadAllLines($opsFile, $utf8) | Where-Object { $_.StartsWith('{"seq":') })
}

function Handle-Client($client, [bool]$isLan) {
  $client.ReceiveTimeout = 6000; $client.SendTimeout = 20000
  $ns = $client.GetStream()
  $buf = New-Object byte[] 65536
  $ms = New-Object IO.MemoryStream
  $headEnd = -1
  while ($headEnd -lt 0) {
    $n = $ns.Read($buf, 0, $buf.Length)
    if ($n -le 0) { return }
    $ms.Write($buf, 0, $n)
    $headEnd = [Text.Encoding]::ASCII.GetString($ms.ToArray()).IndexOf("`r`n`r`n")
    if ($headEnd -lt 0 -and $ms.Length -gt 65536) { return }
  }
  $all = $ms.ToArray()
  $lines = [Text.Encoding]::ASCII.GetString($all, 0, $headEnd) -split "`r`n"
  $parts = $lines[0] -split ' '
  if ($parts.Length -lt 2) { return }
  $method = $parts[0].ToUpper()
  $qs = ''; $pq = $parts[1] -split '\?', 2; if ($pq.Length -gt 1) { $qs = $pq[1] }
  $path = [Uri]::UnescapeDataString($pq[0])
  $q = @{}; foreach ($kv in ($qs -split '&')) { $i = $kv.IndexOf('='); if ($i -gt 0) { $q[$kv.Substring(0, $i)] = [Uri]::UnescapeDataString($kv.Substring($i + 1).Replace('+', ' ')) } }
  $hdr = @{}
  foreach ($ln in $lines[1..($lines.Length - 1)]) { $i = $ln.IndexOf(':'); if ($i -gt 0) { $hdr[$ln.Substring(0, $i).Trim().ToLower()] = $ln.Substring($i + 1).Trim() } }
  # PC side answers only to "localhost" (blocks DNS-rebinding tricks from web pages).
  $hostName = ([string]$hdr['host']).ToLower()
  if (-not $isLan -and $hostName -notmatch "^(localhost|127\.0\.0\.1|\[::1\])(:$port)?$") { Send-Json $ns 403 @{ ok = $false; error = 'Wrong address' }; return }

  $body = New-Object byte[] 0
  $len = 0; if ($hdr['content-length']) { [void][int]::TryParse($hdr['content-length'], [ref]$len) }
  $maxLen = 20MB; if ($isLan) { $maxLen = 8KB }   # phones only send small ticks and requests
  if ($len -gt $maxLen) { Send-Json $ns 413 @{ ok = $false; error = 'Too big' }; return }
  if ($len -gt 0) {
    $bs = New-Object IO.MemoryStream
    $start = $headEnd + 4
    if ($all.Length -gt $start) { $bs.Write($all, $start, $all.Length - $start) }
    while ($bs.Length -lt $len) { $n = $ns.Read($buf, 0, $buf.Length); if ($n -le 0) { break }; $bs.Write($buf, 0, $n) }
    $body = $bs.ToArray()
  }
  $canWrite = ($method -eq 'POST' -and $hdr['x-sb-save'] -eq '1')   # custom header: other websites cannot write here

  if ($path -eq '/api/ping') { Send-Json $ns 200 @{ ok = $true; app = 'staff-board' }; return }

  # ---------- Phones (shop Wi-Fi) ----------
  if ($isLan) {
    if ($path.StartsWith('/api/')) {
      $k = [string]$hdr['x-key']; $me = ''
      if ($k.Length -ge 16) { $keys = Get-Keys; foreach ($sid in $keys.Keys) { if ($keys[$sid] -eq $k) { $me = $sid } } }
      if (-not $me) { Send-Resp $ns 403 'application/json; charset=utf-8' ($utf8.GetBytes('{"ok":false,"needKey":true,"error":"Scan your QR code from the PC again"}')) @{ 'X-Need-Key' = '1' } $false; return }
      if ($path -eq '/api/state' -and $method -eq 'GET') {
        $b = 'null'; if (Test-Path -LiteralPath $boardFile) { $b = [IO.File]::ReadAllText($boardFile, $utf8) }
        $ops = (Read-OpLines) -join ','
        $script:seen[$me] = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ'); Save-Seen
        Send-Text $ns 200 ('{"ok":true,"me":"' + $me + '","now":"' + (Get-Date).ToString('yyyy-MM-ddTHH:mm:ss') + '","board":' + $b + ',"ops":[' + $ops + ']}') $null; return
      }
      if ($path -eq '/api/op' -and $canWrite) {
        $txt = $utf8.GetString($body).Replace("`r", ' ').Replace("`n", ' ').Trim()
        $ok = $false
        if ($txt.StartsWith('{') -and $txt.EndsWith('}')) { try { $o = $txt | ConvertFrom-Json; $ok = ($o -is [psobject]) -and ([string]$o.t -match '^(status|req|cancelReq|stale)$') } catch { $ok = $false } }
        if (-not $ok) { Send-Json $ns 400 @{ ok = $false; error = 'Bad data' }; return }
        $txt = ($o | ConvertTo-Json -Compress -Depth 3).Replace("`r", ' ').Replace("`n", ' ')   # written fresh, so the line is always valid
        $seq = 0; if (Test-Path -LiteralPath $seqFile) { [void][int]::TryParse(([IO.File]::ReadAllText($seqFile)).Trim(), [ref]$seq) }
        $seq++; [IO.File]::WriteAllText($seqFile, [string]$seq, $utf8)
        # "by" and "at" are written by this helper and placed last, so a phone cannot pretend to be someone else.
        $line = '{"seq":' + $seq + ',"op":' + $txt + ',"at":"' + (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ') + '","by":"' + $me + '"}'
        [IO.File]::AppendAllText($opsFile, $line + "`n", $utf8)
        Send-Json $ns 200 @{ ok = $true; seq = $seq }; return
      }
      Send-Json $ns 403 @{ ok = $false }; return
    }
    if ($method -ne 'GET' -and $method -ne 'HEAD') { Send-Json $ns 405 @{ ok = $false }; return }
    # Phones get the phone page and its files only.
    if ($path -eq '/' -or $path -eq '') { $path = '/phone.html' }
    if (@('/phone.html', '/core.js', '/sw.js', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/apple-touch-icon.png', '/icons/icon.png') -notcontains $path) {
      Send-Resp $ns 404 'text/plain; charset=utf-8' ($utf8.GetBytes('Not found')) $null ($method -eq 'HEAD'); return
    }
  } else {
    # ---------- PC app (localhost) ----------
    if ($path -eq '/api/state' -and $method -eq 'GET') {
      $b = 'null'; if (Test-Path -LiteralPath $boardFile) { $b = [IO.File]::ReadAllText($boardFile, $utf8) }
      $ops = (Read-OpLines) -join ','
      Send-Text $ns 200 ('{"ok":true,"me":"owner","rev":"' + (Get-Rev $boardFile) + '","now":"' + (Get-Date).ToString('yyyy-MM-ddTHH:mm:ss') + '","board":' + $b + ',"ops":[' + $ops + ']}') $null; return
    }
    if ($path -eq '/api/save') {
      if (-not $canWrite) { Send-Json $ns 403 @{ ok = $false }; return }
      $txt = $utf8.GetString($body).Trim()
      if (-not ($txt.StartsWith('{') -and $txt.EndsWith('}'))) { Send-Json $ns 400 @{ ok = $false; error = 'Bad data' }; return }
      $want = $hdr['x-if-rev']; $cur = Get-Rev $boardFile
      if ($want -and $want -ne $cur) { Send-Json $ns 409 @{ ok = $false; error = 'Changed meanwhile'; rev = $cur }; return }
      # One backup per day (last 30 kept).
      if (Test-Path -LiteralPath $boardFile) {
        $bk = Join-Path $bakDir ('board-' + (Get-Date).ToString('yyyy-MM-dd') + '.json')
        if (-not (Test-Path -LiteralPath $bk)) { Copy-Item -LiteralPath $boardFile -Destination $bk; Get-ChildItem -LiteralPath $bakDir -Filter 'board-*.json' | Sort-Object Name -Descending | Select-Object -Skip 30 | Remove-Item -Force }
      }
      Save-Atomic $boardFile ($utf8.GetBytes($txt))
      # Phone ticks already folded into the board are removed from the phone list.
      $m = [regex]::Match($txt, '"opsUpto"\s*:\s*(\d+)')
      if ($m.Success) {
        $upto = [int]$m.Groups[1].Value
        $keep = @(Read-OpLines | Where-Object { $mm = [regex]::Match($_, '^\{"seq":(\d+)'); $mm.Success -and [int]$mm.Groups[1].Value -gt $upto })
        $old = @(Read-OpLines)
        if ($keep.Count -ne $old.Count) { [IO.File]::WriteAllText($opsFile, (($keep | ForEach-Object { $_ + "`n" }) -join ''), $utf8) }
      }
      Send-Json $ns 200 @{ ok = $true; rev = (Get-Rev $boardFile) }; return
    }
    if ($path -eq '/api/keys' -and $method -eq 'GET') {
      $h = Get-Keys; $o = @{}; foreach ($k in $h.Keys) { $o[$k] = $h[$k] }
      $sn = @{}; foreach ($k in $script:seen.Keys) { $sn[$k] = $script:seen[$k] }
      Send-Json $ns 200 @{ ok = $true; keys = $o; seen = $sn }; return
    }
    if ($path -eq '/api/newkey') {
      if (-not $canWrite) { Send-Json $ns 403 @{ ok = $false }; return }
      $sid = [string]$q['staff']
      if ($sid -notmatch '^s[a-z0-9]{1,14}$') { Send-Json $ns 400 @{ ok = $false }; return }
      $h = Get-Keys
      if ($q['remove'] -eq '1') { $h.Remove($sid) } else { $h[$sid] = New-Key }
      Save-Keys $h
      Send-Json $ns 200 @{ ok = $true; key = [string]$h[$sid] }; return
    }
    if ($path -eq '/api/lan-info') {
      $ip = Get-LanIpCached
      Send-Json $ns 200 @{ ok = [bool]($ip -and -not $script:lanError); ip = $ip; port = $lanPort; error = $script:lanError }; return
    }
    if ($method -ne 'GET' -and $method -ne 'HEAD') { Send-Json $ns 405 @{ ok = $false }; return }
    if ($path -eq '/' -or $path -eq '') { $path = '/pc.html' }
  }

  # ---------- The app's own files ----------
  $full = ''
  try { if ($path -notmatch '[:*?"<>|]') { $full = [IO.Path]::GetFullPath((Join-Path $here ($path.TrimStart('/') -replace '/', [IO.Path]::DirectorySeparatorChar))) } } catch { $full = '' }
  $ext = ''; if ($full) { $ext = [IO.Path]::GetExtension($full).ToLower() }
  $dataRoot = [IO.Path]::GetFullPath($dataDir).TrimEnd('\', '/') + [IO.Path]::DirectorySeparatorChar
  if (-not $full -or -not $full.StartsWith($root, [StringComparison]::OrdinalIgnoreCase) -or $full.StartsWith($dataRoot, [StringComparison]::OrdinalIgnoreCase) -or
      @('.html', '.js', '.webmanifest', '.png', '.ico') -notcontains $ext -or -not (Test-Path -LiteralPath $full -PathType Leaf)) {
    Send-Resp $ns 404 'text/plain; charset=utf-8' ($utf8.GetBytes('Not found')) $null ($method -eq 'HEAD'); return
  }
  Send-Resp $ns 200 $types[$ext] ([IO.File]::ReadAllBytes($full)) $null ($method -eq 'HEAD')
}

while ($true) {
  $busy = $false
  foreach ($l in $listeners) {
    if ($l.Pending()) {
      $busy = $true
      $c = $l.AcceptTcpClient()
      try { Handle-Client $c ($l.LocalEndpoint.Port -eq $lanPort) } catch { Write-Host "Request error: $($_.Exception.Message)" } finally { try { $c.Close() } catch { } }
    }
  }
  if (-not $busy) { Start-Sleep -Milliseconds 15 }
}
