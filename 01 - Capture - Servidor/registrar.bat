@echo off
rem Registra o ajudante que deixa a extensao Capta ligar o servidor.
rem Rodar uma vez; repetir sempre que mover a pasta do projeto de lugar.
reg add "HKCU\Software\Google\Chrome\NativeMessagingHosts\capta.servidor" /ve /t REG_SZ /d "%~dp0capta.servidor.json" /f
echo.
echo Pronto. Recarregue a extensao Capta em chrome://extensions
pause
