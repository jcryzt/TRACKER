@echo off
setlocal
cd /d "%~dp0"
python package_server.py
if errorlevel 1 exit /b 1
echo Package ready: dist\tracker-server.zip
