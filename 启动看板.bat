@echo off
chcp 936 >nul
cd /d "%~dp0"
title 广州租房数据看板

rem 依次尝试：PATH 里的 python -> py 启动器 -> 本地安装路径
python --version >nul 2>nul
if not errorlevel 1 (
    python serve.py %*
    goto end
)

py -3 --version >nul 2>nul
if not errorlevel 1 (
    py -3 serve.py %*
    goto end
)

if exist "%LOCALAPPDATA%\Python\bin\python.exe" (
    "%LOCALAPPDATA%\Python\bin\python.exe" serve.py %*
    goto end
)

echo.
echo 没有找到可用的 Python。
echo 也可以直接双击 web\index.html 打开网页（图表库需要联网）。
echo.
pause
exit /b 1

:end
echo.
echo 已停止，按任意键关闭窗口。
pause >nul
