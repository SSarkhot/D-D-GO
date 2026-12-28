@echo off
cd /d "%~dp0"
if exist "data\node-path.txt" set /p NODEBIN=<"data\node-path.txt"
if defined NODEBIN if exist "%NODEBIN%\node.exe" set "PATH=%NODEBIN%;%PATH%"
node -e "if(+process.versions.node.split('.')[0]<24)process.exit(1)" 2>nul
if errorlevel 1 (
 echo Install Node 24 or newer and reopen this window.
 exit /b 1
)
exit /b 0
