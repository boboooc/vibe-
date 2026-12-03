@echo off
rem ============================================================
rem  NoxPad launcher
rem  - starts a local static server hidden in the background
rem  - reuses an already running NoxPad server (no duplicates)
rem  - opens the app in native window mode (Edge/Chrome --app)
rem ============================================================
setlocal enableextensions
set "ROOT=%~dp0"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"
set "APPDIR=%ROOT%\noxpad"

if not exist "%APPDIR%\index.html" (
  echo [NoxPad] Не найдены файлы приложения: "%APPDIR%\index.html"
  echo Положите этот .bat рядом с папкой noxpad.
  pause
  exit /b 1
)

rem ---------- locate a browser with app mode ----------
set "BROWSER="
set "EDGE1=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
set "EDGE2=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
set "CHROME1=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
set "CHROME2=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
set "CHROME3=%LocalAppData%\Google\Chrome\Application\chrome.exe"
if exist "%EDGE1%" set "BROWSER=%EDGE1%"
if not defined BROWSER if exist "%EDGE2%" set "BROWSER=%EDGE2%"
if not defined BROWSER if exist "%CHROME1%" set "BROWSER=%CHROME1%"
if not defined BROWSER if exist "%CHROME2%" set "BROWSER=%CHROME2%"
if not defined BROWSER if exist "%CHROME3%" set "BROWSER=%CHROME3%"

rem ---------- locate python (server) ----------
set "PY="
where python >nul 2>nul && set "PY=python"
if not defined PY where py >nul 2>nul && set "PY=py"

rem ---------- pick a port: reuse running NoxPad, skip busy ports ----------
set "PORT="
for %%P in (8765 8766 8767 8768) do (
  if not defined PORT (
    powershell -NoProfile -Command "try{$r=Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 'http://127.0.0.1:%%P/noxpad/'; if($r.Content -match 'noxpad|NoxPad'){exit 0}else{exit 2}}catch{exit 1}" >nul 2>nul
    if errorlevel 2 (echo [NoxPad] Порт %%P занят другим приложением, пробую следующий...) else (set "PORT=%%P")
  )
)
if not defined PORT set "PORT=8765"

rem ---------- is NoxPad already served on the chosen port? ----------
powershell -NoProfile -Command "try{$r=Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 'http://127.0.0.1:%PORT%/noxpad/'; if($r.Content -match 'noxpad|NoxPad'){exit 0}else{exit 2}}catch{exit 1}" >nul 2>nul

if errorlevel 1 (
  rem not running yet - need to start a server
  if not defined PY (
    echo [NoxPad] Python не найден - открываю файл напрямую.
    echo Для офлайн-PWA и установки приложения установите Python ^(python.org^).
    set "URL=file:///%APPDIR:\=/%/index.html"
    goto open
  )
  echo [NoxPad] Запускаю локальный сервер на порту %PORT%...
  powershell -NoProfile -Command "Start-Process -WindowStyle Hidden -WorkingDirectory '%ROOT%' -FilePath '%PY%' -ArgumentList '-m','http.server','%PORT%','--bind','127.0.0.1'" >nul 2>nul
  powershell -NoProfile -Command "for($i=0;$i -lt 40;$i++){try{Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 'http://127.0.0.1:%PORT%/noxpad/' | Out-Null; exit 0}catch{}; Start-Sleep -Milliseconds 250}; exit 1" >nul 2>nul
)

set "URL=http://127.0.0.1:%PORT%/noxpad/"

:open
if defined BROWSER (
  start "" "%BROWSER%" --app="%URL%" --user-data-dir="%LocalAppData%\NoxPad\profile" --no-first-run --no-default-browser-check
) else (
  start "" "%URL%"
)
exit /b 0
