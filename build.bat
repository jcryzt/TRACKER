@echo off
setlocal enabledelayedexpansion

:: ── TRACKER — Script de Build ────────────────────────────────────────────────
:: Gera dist\tracker.exe e empacota dist\tracker_v4.1.zip
:: Pré-requisitos: Python 3.10+, .venv ativado, pyinstaller instalado
:: Uso: build.bat  (rodar dentro da pasta tracker\)

set VERSION=v4.1
set ZIP_NAME=tracker_%VERSION%.zip
set DIST=dist

echo.
echo  ===================================================
echo   TRACKER %VERSION% — Build
echo  ===================================================
echo.

:: ── Verifica pyinstaller ──────────────────────────────────────────────────────
where pyinstaller >nul 2>&1
if errorlevel 1 (
    echo [ERRO] pyinstaller nao encontrado.
    echo        Ative o .venv e rode: pip install pyinstaller
    pause
    exit /b 1
)

:: ── Limpa builds anteriores ───────────────────────────────────────────────────
echo [1/4] Limpando builds anteriores...
if exist build rmdir /s /q build
if exist %DIST%\tracker.exe del /q %DIST%\tracker.exe
if exist %DIST%\%ZIP_NAME% del /q %DIST%\%ZIP_NAME%

:: ── Build PyInstaller ─────────────────────────────────────────────────────────
echo [2/4] Compilando com PyInstaller...
pyinstaller tracker.spec --clean --noconfirm
if errorlevel 1 (
    echo [ERRO] Falha no PyInstaller.
    pause
    exit /b 1
)

if not exist %DIST%\tracker.exe (
    echo [ERRO] tracker.exe nao foi gerado.
    pause
    exit /b 1
)

echo        OK — %DIST%\tracker.exe gerado.

:: ── Copia arquivos de distribuição ───────────────────────────────────────────
echo [3/4] Copiando arquivos de distribuicao...
copy /y config.example.py %DIST%\config.example.py >nul

:: ── Empacota zip ─────────────────────────────────────────────────────────────
echo [4/4] Empacotando %ZIP_NAME%...
powershell -NoProfile -Command ^
  "Compress-Archive -Force -Path '%DIST%\tracker.exe','%DIST%\config.example.py' -DestinationPath '%DIST%\%ZIP_NAME%'"

if errorlevel 1 (
    echo [ERRO] Falha ao criar o ZIP.
    pause
    exit /b 1
)

:: ── Resultado ─────────────────────────────────────────────────────────────────
echo.
echo  ===================================================
echo   Build concluido com sucesso!
echo.
for %%F in (%DIST%\tracker.exe)    do echo   tracker.exe   %%~zF bytes
for %%F in (%DIST%\%ZIP_NAME%)     do echo   %ZIP_NAME%    %%~zF bytes
echo  ===================================================
echo.

pause
