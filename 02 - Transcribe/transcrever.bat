@echo off
chcp 65001 >nul
rem Transcreve as pastas "T - " (aulas sem legenda, com audio.m4a) dentro de ..\#CURSOS.
rem Pode fechar e rodar de novo: retoma de onde parou. Usa o Python instalado pelo instalar.bat.
"%~dp0..\01 - Capture - Servidor\.venv\Scripts\python.exe" "%~dp0transcrever.py" "%~dp0..\#CURSOS" %*
pause
