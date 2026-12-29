@echo off
setlocal
title Conferente - Impressao pelo celular
powershell.exe -NoProfile -File "%~dp0install.ps1"
if errorlevel 1 echo Instalacao nao concluida. Envie uma foto desta janela para a TI.
pause
