@echo off
setlocal
cd /d "%~dp0..\"
set "CARDBROWSER_DIAGNOSTICS=1"
pythonw.exe tests\demo.py
