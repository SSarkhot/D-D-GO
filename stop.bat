@echo off
setlocal
call "%~dp0runtime.bat" || exit /b 1
node --env-file-if-exists=.env stop.mjs
if errorlevel 1 pause
