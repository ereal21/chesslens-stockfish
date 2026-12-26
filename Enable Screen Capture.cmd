@echo off
setlocal
rem Opt in to optional online recognition-image downloads for screen capture.
call "%~dp0Start ChessLens.cmd" -EnableCapture %*
set "CHESSLENS_EXIT=%ERRORLEVEL%"
if not "%CHESSLENS_EXIT%"=="0" if "%~1"=="" pause
exit /b %CHESSLENS_EXIT%
