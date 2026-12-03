@echo off
rem ============================================================
rem  NoxPad launcher v3
rem  - hidden local server with /proxy route (Sound Browser)
rem  - reuses an already running server (no duplicates)
rem  - optional VB-Cable setup for Discord / games
rem  - opens the app in a native window (Edge / Chrome --app)
rem ============================================================
setlocal enableextensions
set "ROOT=%~dp0"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"
set "APPDIR=%ROOT%\noxpad"
set "CFGDIR=%LocalAppData%\NoxPad"
set "CFG=%CFGDIR%\config.txt"
set "PORT="

if not exist "%APPDIR%\index.html" (
  echo [NoxPad] Не найдены файлы приложения: "%APPDIR%\index.html"
  echo Положите этот .bat рядом с папкой noxpad.
  pause
  exit /b 1
)

if not exist "%CFGDIR%" mkdir "%CFGDIR%" >nul 2>nul
if not exist "%ROOT%\noxpad-server.py" goto no_server

rem ---------- locate browser with app mode ----------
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

rem ---------- locate python ----------
set "PY="
where python >nul 2>nul && set "PY=python"
if not defined PY where py >nul 2>nul && set "PY=py"
if not defined PY goto no_server

rem ---------- optional VB-Cable ----------
call :vbcable

rem ---------- find a free port / reuse running server ----------
for %%P in (8765 8766 8767 8768) do (
  if not defined PORT (
    call :probe %%P
    if not errorlevel 1 (set "PORT=%%P") else (
      call :start_on %%P
      if not errorlevel 1 (set "PORT=%%P")
    )
  )
)
if not defined PORT goto no_server

set "URL=http://127.0.0.1:%PORT%/noxpad/"
goto open

:no_server
echo [NoxPad] Локальный сервер недоступен (нет Python или noxpad-server.py).
echo Для Браузера звуков и офлайн-PWA установите Python: https://www.python.org/downloads/
set "URL=file:///%APPDIR:\=/%/index.html"

:open
if defined BROWSER (
  start "" "%BROWSER%" --app="%URL%" --user-data-dir="%LocalAppData%\NoxPad\profile" --no-first-run --no-default-browser-check
) else (
  start "" "%URL%"
)
exit /b 0

rem ============================================================
rem  subroutines
rem ============================================================
:probe
powershell -NoProfile -Command "try{Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 'http://127.0.0.1:%1/health' | Out-Null; exit 0}catch{exit 1}" >nul 2>nul
exit /b %errorlevel%

:start_on
powershell -NoProfile -Command "Start-Process -WindowStyle Hidden -WorkingDirectory '%ROOT%' -FilePath '%PY%' -ArgumentList 'noxpad-server.py','--port','%1','--directory','%ROOT%'" >nul 2>nul
powershell -NoProfile -Command "for($i=0;$i -lt 30;$i++){try{Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 'http://127.0.0.1:%1/health' | Out-Null; exit 0}catch{}; Start-Sleep -Milliseconds 250}; exit 1" >nul 2>nul
exit /b %errorlevel%

:vbcable
set "VBS="
if exist "%CFG%" for /f "tokens=1,2 delims==" %%a in ("%CFG%") do if /i "%%a"=="vbcable" set "VBS=%%b"
if defined VBS exit /b 0
powershell -NoProfile -Command "if (Get-CimInstance Win32_SoundDevice -ErrorAction SilentlyContinue | Where-Object { $_.Name -match 'CABLE' }) { exit 0 } else { exit 1 }" >nul 2>nul
if not errorlevel 1 (
  >>"%CFG%" echo vbcable=installed
  exit /b 0
)
powershell -NoProfile -Command "Add-Type -AssemblyName PresentationFramework; $r=[System.Windows.MessageBox]::Show('Установить бесплатный драйвер VB-Cable, чтобы транслировать звуки NoxPad в микрофон (Discord, игры)?','NoxPad',[System.Windows.MessageBoxButton]::YesNo,[System.Windows.MessageBoxImage]::Question); if($r -eq 'Yes'){exit 0}else{exit 1}" >nul 2>nul
if errorlevel 1 (
  >>"%CFG%" echo vbcable=declined
  exit /b 0
)
echo [NoxPad] Скачиваю VB-Cable (один раз)...
powershell -NoProfile -Command "$ProgressPreference='SilentlyContinue'; $zip=Join-Path $env:TEMP 'VBCABLE.zip'; $dir=Join-Path $env:TEMP 'VBCABLE'; $urls=@('https://download.vb-audio.com/Download_CABLE/VBCABLE_Driver_Pack45.zip','https://download.vb-audio.com/Download_CABLE/VBCABLE_Driver_Pack43.zip'); $ok=$false; foreach($u in $urls){ try{ Invoke-WebRequest $u -OutFile $zip -UseBasicParsing; $ok=$true; break }catch{} }; if(-not $ok){ exit 1 }; try{ Expand-Archive -Force $zip $dir }catch{ exit 2 }; $exe=Join-Path $dir 'VBCABLE_Setup_x64.exe'; if(Test-Path $exe){ Start-Process -Verb RunAs -FilePath $exe; exit 0 } else { exit 2 }" >nul 2>nul
if errorlevel 1 (
  echo [NoxPad] Не удалось скачать VB-Cable. Скачай вручную: https://vb-audio.com/Cable/
  exit /b 0
)
>>"%CFG%" echo vbcable=installed
echo [NoxPad] После установки VB-Cable перезагрузи ПК и выбери CABLE Input в настройках NoxPad.
exit /b 0