@echo off
chcp 936 >nul
cd /d "%~dp0"
set "ELECTRON_RUN_AS_NODE="

rem 如果 pnpm 不在 PATH 里，退回本机安装的位置
where pnpm >nul 2>&1
if errorlevel 1 set "PATH=D:\DevTools\nodejs;%PATH%"

where pnpm >nul 2>&1
if errorlevel 1 goto nopnpm

if not exist "node_modules\electron\dist\electron.exe" (
  echo 首次运行，正在安装依赖，大概需要一两分钟……
  call pnpm install
  if errorlevel 1 goto fail
)

echo 正在构建界面……
call pnpm build
if errorlevel 1 goto fail

echo 启动 GitBuddy……
call pnpm start
if errorlevel 1 goto fail
exit /b 0

:nopnpm
echo.
echo 找不到 pnpm。请确认这个目录存在：D:\DevTools\nodejs
echo 如果里面没有 node.exe，说明 Node 被删了或挪走了。
echo.
pause
exit /b 1

:fail
echo.
echo --------------------------------------------
echo 启动失败。请把上面的错误信息截图发给我。
echo --------------------------------------------
echo.
pause
exit /b 1
