@echo off
setlocal
set "app=%LOCALAPPDATA%\Programs\Kivo\Kivo.exe"
set "stage="
if exist "%~dp0..\dist\stage.txt" set /p "stage="<"%~dp0..\dist\stage.txt"
if defined stage if exist "%stage%\Kivo.exe" set "app=%stage%\Kivo.exe"
set "preview=%LOCALAPPDATA%\Kivo\FirstFlightPreview"
if not exist "%app%" (
  echo Install Kivo first using dist\KivoSetup.exe.
  pause
  exit /b 1
)
if not exist "%preview%" mkdir "%preview%" || exit /b 1
copy /y "%~dp0..\branding\preview-prefs.js" "%preview%\user.js" >nul || exit /b 1
start "" "%app%" -purgecaches -no-remote -profile "%preview%" -url about:blank
