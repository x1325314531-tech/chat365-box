@echo off
chcp 65001 >nul



cd /d "%~dp0"



echo [1]正在删除 node_modules ...

if exist node_modules rmdir /s /q node_modules



echo [2]正在删除 frontend\node_modules ...

if exist frontend\node_modules rmdir /s /q frontend\node_modules



echo [3]正在安装 electron 根目录依赖...

call npm install --registry=https://registry.npmmirror.com

if errorlevel 1 goto :ERR



echo [4]正在安装 frontend 依赖...

pushd frontend

call npm install --registry=https://registry.npmmirror.com

if errorlevel 1 popd & goto :ERR

popd



echo [5]正在重建 sqlite 依赖...

call npm run re-sqlite

if errorlevel 1 goto :ERR



echo [6]正在启动项目...

call npm run dev

if errorlevel 1 goto :ERR



echo [7]项目启动流程已结束。

pause

exit /b 0



:ERR
echo.
echo [错误] 上一步执行失败，请查看上方日志。窗口将保持打开。
pause
exit /b 1


