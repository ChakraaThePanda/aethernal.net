@echo off
rem Removes Aethernal.net Relay from this PC. What WoW saved is kept.
if not exist "%~dp0files\uninstall.ps1" (
  echo Please extract the zip first: right-click it, choose Extract All, then run Uninstall.cmd from there.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0files\uninstall.ps1"
pause
