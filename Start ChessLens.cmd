@echo off
setlocal
rem Windows PowerShell runs this local script for this process only.
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\bootstrap-windows.ps1" %*
set "CHESSLENS_EXIT=%ERRORLEVEL%"
if not "%CHESSLENS_EXIT%"=="0" if "%~1"=="" pause
exit /b %CHESSLENS_EXIT%
