@echo off
chcp 65001 >nul
node "%~dp0daemon.mjs" --port 9222 --collect
echo.
pause
