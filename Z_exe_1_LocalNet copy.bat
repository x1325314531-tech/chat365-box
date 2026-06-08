@echo off
chcp 65001 >nul
setlocal

cd /d "%~dp0"

REM LocalNet 完整打包：先构建前端与主进程，再执行 win64 打包
call npm run build-frontend
if errorlevel 1 (
  echo.
  echo [ERROR] npm run build-frontend failed. ExitCode=%errorlevel%
  pause
  exit /b %errorlevel%
)

call npm run build-electron
if errorlevel 1 (
  echo.
  echo [ERROR] npm run build-electron failed. ExitCode=%errorlevel%
  pause
  exit /b %errorlevel%
)

call npm run build-w
if errorlevel 1 (
  echo.
  echo [ERROR] npm run build-w failed. ExitCode=%errorlevel%
  pause
  exit /b %errorlevel%
)

echo.
echo [OK] LocalNet package build finished.
pause
