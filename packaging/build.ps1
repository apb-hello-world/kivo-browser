$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    New-Item -ItemType Directory -Force dist | Out-Null
    & .\packaging\compile.cmd
    if ($LASTEXITCODE) { throw "Kivo launcher build failed" }
    python packaging/stage.py
    if ($LASTEXITCODE) { throw "Kivo staging failed" }
    $stage = Get-Content dist/stage.txt
    & .\.mozbuild\nsis\bin\makensis.exe /V2 "/DSTAGE=$stage" .\packaging\setup.nsi
    if ($LASTEXITCODE) { throw "Kivo installer build failed" }
    Get-FileHash dist/KivoSetup.exe
} finally {
    Pop-Location
}
