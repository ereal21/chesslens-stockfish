@echo off
cd /d "%~dp0"
if exist "node_modules\electron\dist\electron.exe" (
  start "" "node_modules\electron\dist\electron.exe" "%~dp0."
  exit /b
)
if exist "dist\Chess Capture\Chess Capture.exe" (
  start "" "dist\Chess Capture\Chess Capture.exe"
  exit /b
)
echo Run Install ChessLens.cmd first. See README.md for requirements.
pause
