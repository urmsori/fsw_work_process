@echo off
if not exist "%~dp0update.ps1" (
  echo Extract the whole zip first, then run update.cmd again.
  pause
  exit /b 1
)
powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -File "%~dp0update.ps1" %*
if errorlevel 1 pause
