# Run only from the generated Windows Sandbox configuration.
param(
    [Parameter(Mandatory)][ValidateSet("user", "machine")][string]$Scope,
    [Parameter(Mandatory)][ValidatePattern("^[A-Fa-f0-9]{64}$")][string]$Expected,
    [ValidatePattern("^[A-Fa-f0-9]{64}$")][string]$Previous
)
$ErrorActionPreference = 'Stop'
if ($env:USERNAME -ne 'WDAGUtilityAccount' -or $PSScriptRoot -ne 'C:\KivoInput' -or
    !(Test-Path -LiteralPath 'C:\KivoResult' -PathType Container) -or ![Environment]::Is64BitProcess) {
    throw 'Requires a fresh 64-bit Windows Sandbox guest'
}

$report = 'C:\KivoResult\result.txt'
if (Test-Path -LiteralPath $report) { throw 'Prepare a new test directory for another run' }
function Write-Result([string]$Text) { Add-Content -LiteralPath $report -Value $Text -Encoding UTF8 }
function Invoke-TestPackage([string]$File) {
    $p = Start-Process -FilePath $File -ArgumentList '/S' -Wait -PassThru -WindowStyle Hidden
    if ($p.ExitCode -ne 0) { throw "Package failed with code $($p.ExitCode)" }
}
function Assert-Registration([string]$Key, [string]$Name, [string]$Value) {
    if ((Get-Item -LiteralPath $Key).GetValue($Name) -ne $Value) { throw "Unexpected $Key $Name" }
}
function Get-DefaultChoices {
    $base = 'HKCU:\Software\Microsoft\Windows'
    foreach ($path in 'Shell\Associations\UrlAssociations\http', 'Shell\Associations\UrlAssociations\https',
                      'CurrentVersion\Explorer\FileExts\.htm', 'CurrentVersion\Explorer\FileExts\.html') {
        # Windows can retain the previous UserChoice alongside the newer selection.
        foreach ($suffix in 'UserChoice', 'UserChoiceLatest\ProgId') {
            $choice = "$base\$path\$suffix"
            if (Test-Path -LiteralPath $choice) {
                "$path\$suffix=$((Get-Item -LiteralPath $choice).GetValue('ProgId'))"
            }
        }
    }
}

# Open a file through its explicit shell class without changing defaults.
# Suppress shell error dialogs so a failed launch cannot stall the run.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class KivoShell {
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
    public struct Info {
        public int size, mask;
        public IntPtr window;
        public string verb, file, parameters, directory;
        public int show;
        public IntPtr instance, idList;
        public string className;
        public IntPtr key;
        public int hotkey;
        public IntPtr icon, process;
    }
    [DllImport("shell32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern bool ShellExecuteEx(ref Info info);
    public static void Open(string name, string target) {
        var info = new Info {size=Marshal.SizeOf(typeof(Info)), mask=0x401, verb="open",
                             className=name, file=target, show=1};
        if (!ShellExecuteEx(ref info))
            throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
    }
}
'@
function Test-Handler([string]$Handler, [string]$Target, [string]$ExpectedUrl) {
    if ($Handler -eq 'KivoHTML') {
        [KivoShell]::Open($Handler, $Target)
        $method = 'shell dispatch'
    } else {
        # The offline guest cannot reliably dispatch a URI to a non-default
        # browser by ProgID. Exercise the exact command verified below.
        Start-Process -FilePath "$app\Kivo.exe" -ArgumentList '--open', ('"' + $Target + '"')
        $method = 'registered command'
    }
    $runtime = "$app\runtime\Kivo.exe"
    $limit = (Get-Date).AddSeconds(100)
    do {
        Start-Sleep -Milliseconds 400
        $window = Get-Process -Name Kivo -ErrorAction SilentlyContinue |
            Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero -and $_.MainWindowTitle -like '*Kivo*' -and
                           $_.Path -eq $runtime -and $_.Responding } |
            Select-Object -First 1
        $cmd = if ($window) { (Get-CimInstance Win32_Process -Filter "ProcessId=$($window.Id)").CommandLine }
    } until (($cmd -and $cmd.Contains('-osint -url')) -or (Get-Date) -gt $limit)
    if (!$window) { throw "$Handler did not launch Kivo" }
    if (!$cmd -or !$cmd.Contains('-osint -url') -or !$cmd.Contains($ExpectedUrl)) { throw "Unexpected target for $Handler" }
    if ($Handler -eq 'KivoHTML') {
        while ($window.MainWindowTitle -notlike '*Kivo Sandbox check*' -and (Get-Date) -lt $limit) {
            Start-Sleep -Milliseconds 400
            $window.Refresh()
        }
        if ($window.MainWindowTitle -notlike '*Kivo Sandbox check*') { throw 'HTML fixture did not render' }
    }
    if (!$window.CloseMainWindow() -or !$window.WaitForExit(30000)) { throw 'Browser did not close normally' }
    Write-Result "PASS $Handler $method and normal exit"
}
function Test-Upgrade {
    $source = "$env:TEMP\previous-setup.exe"
    Copy-Item -LiteralPath "$PSScriptRoot\previous\$setup" -Destination $source
    if ((Get-FileHash -LiteralPath $source).Hash -ne $Previous) { throw 'Incorrect earlier package' }
    Invoke-TestPackage $source
    Test-Handler KivoHTML $page 'Kivo%20check.html'
    $before = (Get-Content -LiteralPath "$app\update.conf").Split('|')
    $manifest = "$PSScriptRoot\$setup.manifest"
    $after = (Get-Content -LiteralPath $manifest).Split('|')
    if ($before[1] -ne $Scope -or $before[2] -ne $after[2] -or $before[3] -ge $after[3] -or
        $after[5] -ne $Expected) { throw 'Unexpected upgrade pair' }
    $queue = "$env:LOCALAPPDATA\Kivo\Updates\$Scope-$($before[2])"
    $pending = "$queue\pending"
    $package = "$queue\$($after[5]).exe"
    if (Test-Path -LiteralPath $pending) { throw 'Unexpected existing queue' }
    [void][IO.Directory]::CreateDirectory($queue)
    Copy-Item -LiteralPath $local -Destination $package
    Copy-Item -LiteralPath $manifest -Destination $pending
    # Simulate a transient sharing violation. The old browser should still
    # open the requested file and leave the signed update queued for retry.
    $lock = [IO.File]::Open($package, 'Open', 'Read', 'None')
    try {
        Test-Handler KivoHTML $page 'Kivo%20check.html'
        if ((Get-Content -LiteralPath "$app\update.conf").Split('|')[3] -ne $before[3] -or
            !(Test-Path -LiteralPath $pending)) { throw 'Update did not defer' }
    } finally { $lock.Dispose() }
    Write-Result "PASS busy installer deferred on $($before[3])"
    # Simulate a damaged installation after the old browser exits. Only the
    # disposable guest copy is affected. The launcher must repair it before
    # forwarding the HTML request, without creating a replacement profile.
    $registryHash = (Get-FileHash -LiteralPath $profiles).Hash
    $archive = "$app\runtime\browser\omni.ja"
    Move-Item -LiteralPath $archive -Destination "$env:TEMP\previous-browser.ja"
    Test-Handler KivoHTML $page 'Kivo%20check.html'
    if ((Get-Content -LiteralPath "$app\update.conf").Split('|')[3] -ne $after[3] -or
        (Test-Path -LiteralPath $pending) -or (Test-Path -LiteralPath $package)) {
        throw 'Signed upgrade or queue cleanup failed'
    }
    Write-Result "PASS launcher retry to $($after[3]) and queue cleanup"
    if (!(Test-Path -LiteralPath $archive -PathType Leaf) -or
        (Get-FileHash -LiteralPath $profiles).Hash -ne $registryHash) {
        throw 'Recovery failed to restore the browser or preserve the profile registry'
    }
    Write-Result 'PASS damaged runtime repaired with higher build and profile registry preserved'
}
try {
    Write-Result "START $Scope $Expected"
    $policy = 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Policies\System'
    Write-Result "Guest EnableLUA=$((Get-Item $policy).GetValue('EnableLUA'))"
    $defaults = @(Get-DefaultChoices) -join '|'
    $machine = $Scope -eq 'machine'
    if ($machine) {
        $software = 'HKLM:\Software'
        $app = "$env:ProgramFiles\Kivo"
        $shortcut = [Environment]::GetFolderPath('CommonPrograms')
        $setup = 'KivoSetup-AllUsers-Signed.exe'
    } else {
        $software = 'HKCU:\Software'
        $app = "$env:LOCALAPPDATA\Programs\Kivo"
        $shortcut = [Environment]::GetFolderPath('Programs')
        $setup = 'KivoSetup-Signed.exe'
    }
    $link = Join-Path $shortcut 'Kivo.lnk'
    $uninstall = "$software\Microsoft\Windows\CurrentVersion\Uninstall\Kivo"
    $client = 'Clients\StartMenuInternet\Kivo'
    $caps = "$client\Capabilities"
    $registered = "$software\RegisteredApplications"
    $keys = @($uninstall, "$software\$client", "$software\Classes\KivoHTML", "$software\Classes\KivoURL")
    foreach ($item in ($keys + @($link, $app, "$env:APPDATA\Kivo"))) {
        if (Test-Path -LiteralPath $item) { throw "Unexpected pre-existing item $item" }
    }
    $local = Join-Path $env:TEMP $setup
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $setup) -Destination $local
    if ((Get-FileHash -LiteralPath $local -Algorithm SHA256).Hash -ne $Expected) {
        throw 'Guest copy does not match verified package'
    }
    $page = Join-Path $env:TEMP 'Kivo check.html'
    Set-Content -LiteralPath $page -Value '<title>Kivo Sandbox check</title>'
    $profiles = "$env:APPDATA\Kivo\profiles.ini"
    foreach ($step in 'install', 'reinstall') {
        if ($Previous -and $step -eq 'install') { Test-Upgrade }
        else { Invoke-TestPackage $local }
        foreach ($item in @($link, "$app\Kivo.exe", "$app\runtime\Kivo.exe", "$app\Uninstall.exe")) {
            if (!(Test-Path -LiteralPath $item -PathType Leaf)) { throw "Missing $item" }
        }
        Assert-Registration $uninstall 'InstallLocation' $app
        Assert-Registration $registered 'Kivo' "Software\$caps"
        if ((New-Object -ComObject WScript.Shell).CreateShortcut($link).TargetPath -ne "$app\Kivo.exe") {
            throw 'Unexpected Start menu target'
        }
        if ((@(Get-DefaultChoices) -join '|') -ne $defaults) { throw 'Setup changed a default association' }
        foreach ($scheme in 'http', 'https') {
            Assert-Registration "$software\$caps\URLAssociations" $scheme 'KivoURL'
        }
        foreach ($extension in '.htm', '.html') {
            Assert-Registration "$software\$caps\FileAssociations" $extension 'KivoHTML'
        }
        foreach ($handler in 'KivoURL', 'KivoHTML') {
            Assert-Registration "$software\Classes\$handler\shell\open\command" '' ('"' + $app + '\Kivo.exe" --open "%1"')
        }
        Assert-Registration "$software\Classes\KivoURL" 'URL Protocol' ''
        Write-Result "PASS $step files and registration"
        if ($step -eq 'install') {
            Test-Handler KivoHTML $page 'Kivo%20check.html'
            Test-Handler KivoURL 'https://example.invalid/kivo-check' 'https://example.invalid/kivo-check'
            $profileHash = (Get-FileHash -LiteralPath $profiles).Hash
        }
        if ((Get-FileHash -LiteralPath $profiles).Hash -ne $profileHash) { throw 'Profile registry changed' }
    }
    $marker = Join-Path $app 'preserve-me.txt'
    Set-Content -LiteralPath $marker -Value 'fixture'
    Invoke-TestPackage "$app\Uninstall.exe"
    foreach ($item in ($keys + @($link, "$app\Kivo.exe", "$app\Uninstall.exe", "$app\runtime\Kivo.exe"))) {
        if (Test-Path -LiteralPath $item) { throw "Uninstall left $item" }
    }
    if ((Test-Path $registered) -and (Get-Item $registered).GetValue('Kivo')) { throw 'Stale registration' }
    if ((@(Get-DefaultChoices) -join '|') -ne $defaults) { throw 'Uninstall changed a default association' }
    if ((Get-Content -LiteralPath $marker) -ne 'fixture') { throw 'Unrelated file removed' }
    if ((Get-FileHash -LiteralPath $profiles).Hash -ne $profileHash) { throw 'Uninstall changed profile registry' }
    Write-Result "PASS $Scope uninstall and preservation"
} catch {
    Write-Result "FAIL $($_.Exception.Message) $($_.ScriptStackTrace)"
    throw
}
