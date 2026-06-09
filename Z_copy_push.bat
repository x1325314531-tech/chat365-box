@echo off
chcp 65001 >nul 2>nul
setlocal EnableDelayedExpansion

REM 源目录 = 本 bat 所在目录
set "SRC=%~dp0"
if "%SRC:~-1%"=="\" set "SRC=%SRC:~0,-1%"
set "DST=D:\CODE\PROJECT-COPY"
set "GITIGNORE=%SRC%\.gitignore"

if not exist "%GITIGNORE%" (
  echo [错误] 找不到 .gitignore: %GITIGNORE%
  exit /b 1
)

if not exist "%DST%" mkdir "%DST%"

REM 始终排除 .git；其余从 .gitignore 解析
set "XD=.git"
set "XF="

for /f "usebackq delims=" %%L in ("%GITIGNORE%") do (
  call :parse_ignore "%%L"
)

echo ========================================
echo 源目录: %SRC%
echo 目标:   %DST%
echo ========================================
echo 排除目录: %XD%
echo 排除文件: %XF%
echo.

robocopy "%SRC%" "%DST%" /E /COPY:DAT /R:1 /W:1 /XD %XD% /XF %XF% /NFL /NDL /NP

set "RC=%ERRORLEVEL%"
REM robocopy: 0-7 均为成功（含无新文件复制）
if %RC% GEQ 8 (
  echo [失败] robocopy 错误码 %RC%
  exit /b %RC%
)

echo.
echo [完成] 已复制到 %DST%

echo.
echo 正在切换到项目目录...
cd /d "%DST%"

echo.
echo 正在自动提交所有更改...
git add .
git commit -m "auto update: 自动同步更新"

echo.
echo 正在推送到 GitHub...
git push

echo.
echo ======================
echo ✅ 推送完成！
echo ======================
pause
exit /b 0

:parse_ignore
set "line=%~1"
if not defined line exit /b 0

REM 跳过注释
set "c1=!line:~0,1!"
if "!c1!"=="#" exit /b 0

REM 去掉首尾空白
for /f "tokens=* delims= " %%a in ("!line!") do set "line=%%a"
if not defined line exit /b 0

REM 以 / 结尾 -> 目录
if "!line:~-1!"=="/" (
  set "p=!line:~0,-1!"
  set "p=!p:/=\!"
  set "XD=!XD! !p!"
  exit /b 0
)

REM 含路径分隔符：末段带扩展名 -> 文件，否则 -> 目录
echo !line! | findstr /C:"/" >nul && (
  set "p=!line:/=\!"
  for %%f in ("!p!") do (
    echo %%~nxf | findstr /R "\." >nul && (
      set "XF=!XF! %%~nxf"
    ) || (
      set "XD=!XD! !p!"
    )
  )
  exit /b 0
)

REM 无路径：有扩展名视为文件，否则视为目录名1
echo !line! | findstr /R "\." >nul && (
  set "XF=!XF! !line!"
) || (
  set "XD=!XD! !line!"
)
exit /b 0
