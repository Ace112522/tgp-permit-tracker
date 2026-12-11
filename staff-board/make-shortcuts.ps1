# First run only: Desktop shortcut for the PC app, and start the helper hidden when Windows starts
# (so the assistants' phones work even when the Staff Board window is closed).
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$sh = New-Object -ComObject WScript.Shell
$d = [Environment]::GetFolderPath('Desktop')
$s = $sh.CreateShortcut((Join-Path $d 'TGP Staff Board.lnk'))
$s.TargetPath = (Join-Path $here 'Open Staff Board.bat'); $s.WorkingDirectory = $here
$s.IconLocation = (Join-Path $here 'icons\icon.ico') + ',0'; $s.WindowStyle = 7; $s.Description = 'TGP Staff Board'; $s.Save()
$st = [Environment]::GetFolderPath('Startup')
$h = $sh.CreateShortcut((Join-Path $st 'TGP Staff Board helper.lnk'))
$h.TargetPath = 'powershell.exe'
$h.Arguments = '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + (Join-Path $here 'server.ps1') + '"'
$h.WorkingDirectory = $here; $h.WindowStyle = 7; $h.Description = 'Lets staff phones reach the TGP Staff Board'; $h.Save()
New-Item -ItemType Directory -Force -Path (Join-Path $here 'data') | Out-Null
Set-Content -Path (Join-Path $here 'data\shortcut-made.txt') -Value 'yes'
