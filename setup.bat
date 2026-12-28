@echo off
setlocal
call "%~dp0runtime.bat" || goto failed
call pnpm install --frozen-lockfile --ignore-scripts || goto failed
node init.mjs || goto failed
if not exist data\seed.json goto failed
call pnpm build || goto failed
echo Ready. Run start.bat.
exit /b 0
:failed
echo Check README.md for prerequisites.
pause
