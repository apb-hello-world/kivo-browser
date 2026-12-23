param(
    [string]$Platform='Both',
    [ValidateSet('Local','Preview','Beta','Stable')][string]$Channel='Local',
    [ValidateSet('Both','User','Machine')][string]$WindowsScope='Both',
    [string]$Version,
    [switch]$Draft,
    [switch]$Publish,
    [switch]$Plan
)
$ErrorActionPreference='Stop'
Push-Location $PSScriptRoot
try {
    $options=@('--platform',$Platform,'--channel',$Channel,'--windows-scope',$WindowsScope)
    if($Version){$options+=@('--version',$Version)}
    if($Draft){$options+='--draft'}
    if($Publish){$options+='--publish'}
    if($Plan){$options+='--plan'}
    python -u packaging/release.py @options
    if($LASTEXITCODE){throw 'Kivo release stopped. Check the last completed step.'}
} finally {Pop-Location}
