@echo off
setlocal
call "%~dp0runtime.bat" || exit /b 1
dir /b data\backups\*.db
set /p "BACKUPNAME=Filename to recover as a separate campaign: "
node maintenance.mjs restore "%BACKUPNAME%"
pause
