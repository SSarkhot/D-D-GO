@echo off
setlocal
call "%~dp0runtime.bat" || goto failed
if not "%~1"=="" set "TABLE=%~1"
node init.mjs || goto failed
node --env-file-if-exists=.env launch.mjs
if not errorlevel 1 exit /b 0
:failed
echo Could not start Lantern. See README.md.
pause
