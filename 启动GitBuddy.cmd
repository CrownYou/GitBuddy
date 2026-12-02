@echo off
chcp 936 >nul
cd /d "%~dp0"
set "ELECTRON_RUN_AS_NODE="

rem 本机的 Node / pnpm 如果不在 PATH 里，可以把自己的路径写进 dev-env.cmd（已 gitignore）
if exist "dev-env.cmd" call "dev-env.cmd"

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
echo 找不到 pnpm。请先安装 Node.js（自带 npm），再执行：npm i -g pnpm
echo 如果已经装了但不在 PATH 里，把它的路径写进本目录的 dev-env.cmd，例如：
echo     set "PATH=D:\你的node目录;%%PATH%%"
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
