@echo off
chcp 65001 >nul
cd /d "%~dp0"

set "NODE="
where node >nul 2>nul && set "NODE=node"
if not defined NODE if exist "%UserProfile%\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe" set "NODE=%UserProfile%\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
if not defined NODE if exist "C:\Program Files\nodejs\node.exe" set "NODE=C:\Program Files\nodejs\node.exe"

if not defined NODE (
  echo [错误] 未找到 Node.js，请先安装：https://nodejs.org
  pause
  exit /b 1
)

echo ============================================
echo   人生彩排 · 对话彩排室  正在启动...
echo ============================================
echo.
echo   首次使用：点右上角 ⚙️ 设置，粘贴 DeepSeek API Key
echo   保持本窗口开启；关闭本窗口即停止服务
echo.

start /b "" "%NODE%" server.js
timeout /t 1 /nobreak >nul
start "人生彩排" "http://127.0.0.1:8787/"
echo 服务运行中，浏览器已打开。关闭本窗口即停止服务。
pause >nul
