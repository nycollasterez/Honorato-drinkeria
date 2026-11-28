@echo off
title Instalar Inicio Automatico - Agente POS-80
set STARTUP_DIR=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup
set SCRIPT_PATH=%~dp0Agente_POS80.ps1
set VBS_FILE=%STARTUP_DIR%\Agente_POS80_Drinkeria.vbs

(
echo Set WshShell = CreateObject("WScript.Shell"^)
echo WshShell.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""%SCRIPT_PATH%""", 0, False
) > "%VBS_FILE%"

echo ========================================================
echo   INSTALACAO CONCLUIDA COM SUCESSO!
echo   O Agente POS-80 agora inicia sozinho com o Windows.
echo   Iniciando o agente agora em segundo plano...
echo ========================================================
wscript.exe "%VBS_FILE%"
timeout /t 4
