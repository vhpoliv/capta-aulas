@echo off
chcp 65001 >nul
title Capta - Instalar
cd /d "%~dp0"
set "SRV=01 - Capture - Servidor"
echo ============================================
echo   Capta - instalacao
echo ============================================
echo.

rem --- 1. Python ---
set "PY="
py -3.12 --version >nul 2>&1 && set "PY=py -3.12"
if not defined PY py -3 --version >nul 2>&1 && set "PY=py -3"
if not defined PY python --version >nul 2>&1 && set "PY=python"
if not defined PY goto :sem_python
echo [1/4] Python encontrado.

rem --- 2. ffmpeg ---
where ffmpeg >nul 2>&1
if errorlevel 1 (
  echo [2/4] Instalando o ffmpeg...
  winget install -e --id Gyan.FFmpeg --accept-source-agreements --accept-package-agreements
) else (
  echo [2/4] ffmpeg ja instalado.
)

rem --- 3. Pacotes Python ---
echo [3/4] Instalando os pacotes Python. Pode demorar alguns minutos...
if not exist "%SRV%\.venv\Scripts\python.exe" %PY% -m venv "%SRV%\.venv"
if not exist "%SRV%\.venv\Scripts\python.exe" goto :erro
"%SRV%\.venv\Scripts\python.exe" -m pip install --upgrade pip -q
where nvidia-smi >nul 2>&1
if errorlevel 1 goto :sem_gpu
"%SRV%\.venv\Scripts\python.exe" -m pip install -r "%SRV%\requirements.txt"
goto :pacotes_ok
:sem_gpu
echo       Sem placa NVIDIA: a transcricao vai usar o processador, que e mais lento.
"%SRV%\.venv\Scripts\python.exe" -m pip install faster-whisper
:pacotes_ok
if errorlevel 1 goto :erro

rem --- 4. Ajudante que deixa a extensao ligar o servidor ---
reg add "HKCU\Software\Google\Chrome\NativeMessagingHosts\capta.servidor" /ve /t REG_SZ /d "%CD%\%SRV%\capta.servidor.json" /f >nul
echo [4/4] Ajudante do Chrome registrado.

echo.
echo ============================================
echo   Pronto! Agora carregue a extensao:
echo   1. Abra chrome://extensions
echo   2. Ligue o "Modo do desenvolvedor", no canto de cima
echo   3. Clique em "Carregar sem compactacao" e escolha a pasta "01 - Capture"
echo ============================================
pause
exit /b 0

:sem_python
echo Nao achei o Python. Instale o Python 3.12 pelo site python.org,
echo marcando "Add python.exe to PATH", e rode este arquivo de novo.
pause
exit /b 1

:erro
echo.
echo Deu erro na instalacao. Leia a mensagem acima e rode este arquivo de novo.
pause
exit /b 1
