@echo off
chcp 65001 >nul
setlocal

if exist out rmdir /s /q out

set EE_ENV=pre

call npm run build-w-local
if errorlevel 1 (
  echo.
  echo [ERROR] npm run build-w-local failed. ExitCode=%errorlevel%
  pause
  exit /b %errorlevel%
)

echo.
echo [OK] Build finished.
pause