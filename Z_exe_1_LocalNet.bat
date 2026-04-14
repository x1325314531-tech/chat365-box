@echo off
chcp 65001 >nul
setlocal

if exist out rmdir /s /q out

call npm run build
if errorlevel 1 (
  echo.
  echo [ERROR] npm run build failed. ExitCode=%errorlevel%
  pause
  exit /b %errorlevel%
)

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