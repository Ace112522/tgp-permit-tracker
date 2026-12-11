@echo off
title TGP Staff Board
cd /d "%~dp0"
rem Start the small helper that keeps the board on this PC and serves the phones (hidden; skips itself if already running).
start "" powershell -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "%~dp0server.ps1"
rem First time only: Desktop shortcut + start the helper hidden when Windows starts (so phones work even if this window is closed).
if not exist "%~dp0data\shortcut-made.txt" powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0make-shortcuts.ps1"
timeout /t 2 /nobreak >nul
rem Open in its own app window, not a browser tab.
set "URL=http://localhost:8771/"
set "PROF=%~dp0data\window-profile"
set "BR="
if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" set "BR=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not defined BR if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" set "BR=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
if not defined BR if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set "BR=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not defined BR if exist "%LocalAppData%\Google\Chrome\Application\chrome.exe" set "BR=%LocalAppData%\Google\Chrome\Application\chrome.exe"
if defined BR (
  start "" "%BR%" --app=%URL% --user-data-dir="%PROF%" --window-size=1440,900 --no-first-run --no-default-browser-check --disable-sync
) else (
  start "" "%URL%"
)
