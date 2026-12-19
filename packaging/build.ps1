param([switch]$Machine,[switch]$Sign)
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    New-Item -ItemType Directory -Force dist | Out-Null
    $compiler = '.\.mozbuild\nsis\bin\makensis.exe'
    $defines = @()
    $name = if ($Machine) { 'KivoSetup-AllUsers' } else { 'KivoSetup' }
    if ($Machine) { $defines += '/DMACHINE' }
    if ($Sign) {
        $compiler = '.\dist\nsis-3.13\makensis.exe'
        if (!(Test-Path $compiler)) { throw 'Extract NSIS 3.13 into dist\nsis-3.13 for signed builds.' }
        & .\packaging\sign.ps1 -Check
        $defines += "/DSIGN_SCRIPT=$PSScriptRoot\sign.ps1", "/DPOWERSHELL=$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
        $name += '-Signed'
    }
    & .\packaging\compile.cmd
    if ($LASTEXITCODE) { throw "Kivo launcher build failed" }
    python packaging/stage.py
    if ($LASTEXITCODE) { throw "Kivo staging failed" }
    $stage = Get-Content dist/stage.txt
    if ($Sign) {
        & .\packaging\sign.ps1 -Path "$stage\runtime\Kivo.exe"
        & .\packaging\sign.ps1 -Path "$stage\Kivo.exe"
    }
    $output = Join-Path $PWD "dist\$name.exe"
    $candidate = "$stage-setup.exe"
    & $compiler /V2 @defines "/DOUTPUT=$candidate" "/DSTAGE=$stage" .\packaging\setup.nsi
    if ($LASTEXITCODE) { throw "Kivo installer build failed" }
    if ($Sign) { & .\packaging\sign.ps1 -Path $candidate }
    Move-Item -LiteralPath $candidate -Destination $output -Force
    Get-FileHash $output
} finally {
    Pop-Location
}
