@echo off
setlocal
cd /d "%~dp0"
node -e "const [major,minor] = process.versions.node.split('.').map(Number); process.exit(major > 22 || (major === 22 && minor >= 12) ? 0 : 1)"
if errorlevel 1 (
  echo Install Node.js 24 x64 with npm from https://nodejs.org/en/download and run this file again.
  goto failed
)
echo Installing ChessLens dependencies from the lockfile...
call npm.cmd ci --no-fund --no-audit
if errorlevel 1 goto failed
call npm.cmd run setup
if errorlevel 1 goto failed
call "Start Chess Capture.cmd"
exit /b 0
:failed
echo Installation stopped. Check the message above and see README.md for help.
pause
exit /b 1
