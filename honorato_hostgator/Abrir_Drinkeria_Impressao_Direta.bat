@echo off
title Honorato Drinkeria - Modo Kiosk de Impressao Direta
echo =========================================================
echo   Iniciando Drinkeria com Impressao Direta (POS-80)
echo   Sem janela de configuracao / Impressao instantanea!
echo =========================================================

set URL=https://www.honoratobarbershop.com.br/drinkeria/

if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" (
    start "" "%ProgramFiles%\Google\Chrome\Application\chrome.exe" --kiosk-printing "%URL%"
    goto :done
)

if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" (
    start "" "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" --kiosk-printing "%URL%"
    goto :done
)

if exist "%LocalAppData%\Google\Chrome\Application\chrome.exe" (
    start "" "%LocalAppData%\Google\Chrome\Application\chrome.exe" --kiosk-printing "%URL%"
    goto :done
)

if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" (
    start "" "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" --kiosk-printing "%URL%"
    goto :done
)

start chrome.exe --kiosk-printing "%URL%"

:done
exit
