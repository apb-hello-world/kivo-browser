@echo off
setlocal
cd /d "%~dp0"
if not exist ..\dist\build mkdir ..\dist\build
for /f "tokens=*" %%i in ('"%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath') do set VSROOT=%%i
if not defined VSROOT set "VSROOT=%ProgramFiles(x86)%\Microsoft Visual Studio\2022\BuildTools"
call "%VSROOT%\VC\Auxiliary\Build\vcvars64.bat" >nul || exit /b 1
if /i "%~1"=="profile-id" (
  cl /nologo /EHsc /O2 /MT /LD /Fo..\dist\build\city.obj /Fe..\dist\build\profile-id.dll ..\firefox\other-licenses\nsis\Contrib\CityHash\cityhash\city.cpp /link /EXPORT:CityHash64 /IMPLIB:..\dist\build\profile-id.lib
  exit /b
)
rc /nologo /fo ..\dist\build\kivo.res kivo.rc || exit /b 1
"%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /optimize+ /out:..\dist\build\KivoMCP.exe KivoMCP.cs || exit /b 1
cl /nologo /std:c++17 /EHsc /W4 /O2 /MT /guard:cf /Fo..\dist\build\kivo.obj /Fe..\dist\build\Kivo.exe kivo.cpp ..\dist\build\kivo.res shell32.lib shlwapi.lib propsys.lib ole32.lib user32.lib uuid.lib /link /SUBSYSTEM:WINDOWS /DYNAMICBASE /NXCOMPAT /GUARD:CF /CETCOMPAT


