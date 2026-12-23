param([switch]$Machine,[switch]$Sign,[switch]$StartupProbe,[string]$PreviousStage,
      [switch]$Install,[switch]$StageUpdate,[switch]$Preview,[switch]$Beta)
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    if($Install -and $StageUpdate){throw 'Choose either Install or StageUpdate.'}
    New-Item -ItemType Directory -Force dist | Out-Null
    if (!$PreviousStage -and (Test-Path dist/stage.txt)) {
        $PreviousStage = Get-Content dist/stage.txt -First 1
        # Only auto-launch a previous staging directory inside this checkout.
        if (!(Test-Path -LiteralPath "$PreviousStage/runtime/Kivo.exe") -or
            (Split-Path -Parent $PreviousStage) -ne (Resolve-Path dist).Path -or
            (Split-Path -Leaf $PreviousStage) -notmatch '^Kivo-[\w-]+$') {
            $PreviousStage = $null
        }
    }
    if ($Install -and (!$Machine -or !$PreviousStage)) {
        throw 'Local upgrade testing requires -Machine and an earlier Kivo stage.'
    }
    $compiler = '.\.mozbuild\nsis\bin\makensis.exe'
    $defines = @()
    $name = if ($Machine) { 'KivoSetup-AllUsers' } else { 'KivoSetup' }
    if ($Machine) { $defines += '/DMACHINE' }
    if ($Beta) { $defines += '/DBETA' }
    if ($Sign) {
        $compiler = '.\dist\nsis-3.13\makensis.exe'
        if (!(Test-Path $compiler)) { throw 'Extract NSIS 3.13 into dist\nsis-3.13 for signed builds.' }
        & .\packaging\sign.ps1 -Check
        # Run the uninstaller hook with the same PowerShell modules as preflight.
        $hostExe = if ($PSVersionTable.PSEdition -eq 'Core') { 'pwsh.exe' } else { 'powershell.exe' }
        $defines += "/DSIGN_SCRIPT=$PSScriptRoot\sign.ps1", "/DPOWERSHELL=$PSHOME\$hostExe"
        $name += '-Signed'
    }
    & .\packaging\compile.cmd
    if ($LASTEXITCODE) { throw "Kivo launcher build failed" }
    $stageArgs = @()
    if ($StartupProbe) {
        if ($Sign) {throw 'Startup diagnostics are for local testing only'}
        $stageArgs += '--startup-probe'
    }
    if ($Sign) { $stageArgs += '--release' }
    python packaging/stage.py @stageArgs
    if ($LASTEXITCODE) { throw "Kivo staging failed" }
    $stage = Get-Content dist/stage.txt
    $updateArgs=@{Stage=$stage;Machine=$Machine;Sign=$Sign;Preview=$Preview;Beta=$Beta}
    & .\packaging\update.ps1 @updateArgs
    # Frontend releases can share a Gecko revision. A distinct application
    # build ID invalidates the old profile's cached browser scripts on upgrade.
    $buildId = [IO.File]::ReadAllText("$stage\update.conf").Split('|')[3]
    if ($buildId -notmatch '^[0-9]{14}$') { throw 'Invalid Kivo build ID' }
    foreach ($ini in "$stage\runtime\application.ini", "$stage\runtime\browser\application.ini") {
        $content = [IO.File]::ReadAllText($ini)
        $pattern = '(?m)^BuildID=[0-9]{14}(?=\r?$)'
        if ([regex]::Matches($content, $pattern).Count -ne 1) { throw "Missing or ambiguous build ID in $ini" }
        [IO.File]::WriteAllText($ini, ($content -replace $pattern, "BuildID=$buildId"))
    }
    if ($Sign) {
        $inputs = Get-Content "$PSScriptRoot\signing-inputs.json" -Raw | ConvertFrom-Json
        $pending = foreach ($item in $inputs.PSObject.Properties) {
            $path = Join-Path "$stage\runtime" $item.Name
            if ($item.Name -ne 'Kivo.exe' -and (Get-FileHash -LiteralPath $path).Hash -ne $item.Value) {
                throw "Staged binary changed: $path"
            }
            $sig = Get-AuthenticodeSignature -LiteralPath $path
            if ($sig.Status -eq 'NotSigned') { $path }
            elseif ($sig.Status -ne 'Valid') { throw "Invalid existing signature: $path" }
        }
        foreach ($path in @($pending) + "$stage\Kivo.exe" + "$stage\runtime\KivoMCP.exe") {
            & .\packaging\sign.ps1 -Path $path
        }
        $files = @(Get-ChildItem -LiteralPath $stage -Recurse -Force -File |
            Where-Object Extension -in '.exe','.dll')
        if ($files.Count -ne @($inputs.PSObject.Properties).Count + 2) { throw 'Unexpected binary inventory' }
        foreach ($file in $files) {
            if ((Get-AuthenticodeSignature -LiteralPath $file.FullName).Status -ne 'Valid') {
                throw "Release signature check failed: $file"
            }
        }
    }
    if ($PreviousStage) {
        $checks = @()
        if ($env:KIVO_1PASSWORD_XPI) {
            # Test cold initialization before anything launches the new runtime.
            $checks += @('--xpi', $env:KIVO_1PASSWORD_XPI, '--initialization-only')
        }
        python tests/first_launch_test.py $PreviousStage $stage @checks
        if ($LASTEXITCODE) { throw "Kivo first-launch regression failed" }
    } else {
        Write-Warning 'No earlier package available for upgrade testing. Supply -PreviousStage to test upgrades.'
    }
    $output = Join-Path $PWD "dist\$name.exe"
    $candidate = "$stage-setup.exe"
    & $compiler /V2 @defines "/DOUTPUT=$candidate" "/DSTAGE=$stage" .\packaging\setup.nsi
    if ($LASTEXITCODE) { throw "Kivo installer build failed" }
    if ($Sign) { & .\packaging\sign.ps1 -Path $candidate }
    Move-Item -LiteralPath $candidate -Destination $output -Force
    & .\packaging\update.ps1 @updateArgs -Installer $output -StageUpdate:$StageUpdate
    Get-FileHash $output
    if ($Install) {
        $installed = Join-Path $env:ProgramFiles 'Kivo'
        $key = 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Kivo'
        if ((Get-ItemProperty $key).InstallLocation -ne $installed) {
            throw 'Expected an existing system-wide Kivo installation.'
        }
        if (Get-Process Kivo -ErrorAction SilentlyContinue) {
            throw 'Close Kivo before installing. The installer is ready in dist.'
        }
        $setup = Start-Process -FilePath $output -ArgumentList '/S' -Verb RunAs -WindowStyle Hidden -Wait -PassThru
        if ($setup.ExitCode -ne 0) { throw "Kivo installer returned $($setup.ExitCode)" }
        # Only Setup is elevated. Test with a disposable profile under the current user.
        $installedChecks = @('--verify-stage', $stage, '--warmup')
        if ($env:KIVO_1PASSWORD_XPI) {
            $installedChecks += @('--xpi', $env:KIVO_1PASSWORD_XPI)
        }
        python tests/first_launch_test.py $PreviousStage $installed @installedChecks
        if ($LASTEXITCODE) { throw "Kivo installed but post-install tests failed" }
    }
} finally {
    Pop-Location
}
