@echo off
rem Installs Aethernal.net Relay. See "How to install.txt".
if not exist "%~dp0files\install.ps1" (
  echo Please extract the zip first: right-click it, choose Extract All, then run Install.cmd from there.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0files\install.ps1"
pause
