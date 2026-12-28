@echo off
setlocal
call "%~dp0runtime.bat" || exit /b 1
node maintenance.mjs backup
pause
