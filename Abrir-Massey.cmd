@echo off
cd /d "%~dp0"
curl.exe -fs http://127.0.0.1:3217/api/health >nul 2>nul
if errorlevel 1 start "Massey" /min node scripts/massey-local.js
for /l %%i in (1,1,20) do (
  curl.exe -fs http://127.0.0.1:3217/api/health >nul 2>nul && goto abrir
  timeout /t 1 >nul
)
exit /b 1
:abrir
start "" "http://127.0.0.1:3217"
