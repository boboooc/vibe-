@echo off
setlocal
set "ROOT=%~dp0"
set "APPDIR=%ROOT%noxpad"
set "PORT=8765"
set "URL=http://localhost:%PORT%/index.html"

if not exist "%APPDIR%\index.html" (
  echo NoxPad files not found: "%APPDIR%\index.html"
  pause
  exit /b 1
)

set "EDGE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not exist "%EDGE%" set "EDGE=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" set "CHROME=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"

where python >nul 2>nul
if errorlevel 1 goto openfile

rem If local port is occupied by another server, open file/app on file path as fallback? Better: use python server on 8768.
set "CHECKPORT=8765"
powershell -NoProfile -Command "try { $r=Invoke-WebRequest -Uri 'http://localhost:8765/index.html' -UseBasicParsing -TimeoutSec 2; if($r.Content -match 'NoxPad|noxpad'){ exit 0 } else { exit 2 } } catch { exit 1 }" >nul 2>nul
if %errorlevel%==0 goto open

set "PORT=8768"
set "URL=http://localhost:%PORT%/index.html"
cd /d "%APPDIR%"
start "NoxPad Server" /min cmd /c "python -m http.server %PORT% --bind 127.0.0.1"
powershell -NoProfile -Command "for($i=0;$i -lt 30;$i++){ try { $r=Invoke-WebRequest -Uri '%URL%' -UseBasicParsing -TimeoutSec 1; if($r.StatusCode -eq 200){ exit 0 } } catch {}; Start-Sleep -Milliseconds 200 }; exit 1" >nul 2>nul
goto open

:openfile
set "URL=file:///%APPDIR:\=/%/index.html"

:open
if exist "%EDGE%" (
  start "" "%EDGE%" --app="%URL%" --user-data-dir="%LOCALAPPDATA%\NoxPad\edge-profile"
  exit /b 0
)
if exist "%CHROME%" (
  start "" "%CHROME%" --app="%URL%" --user-data-dir="%LOCALAPPDATA%\NoxPad\chrome-profile"
  exit /b 0
)
start "" "%URL%"
