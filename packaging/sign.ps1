param(
    [Parameter(Mandatory,ParameterSetName='Sign')][string]$Path,
    [Parameter(Mandatory,ParameterSetName='Check')][switch]$Check
)
$ErrorActionPreference = 'Stop'
$client = Join-Path $PSScriptRoot '..\dist\sign-1.0.151\bin\x64\Azure.CodeSigning.Dlib.dll'
$sdk = "${env:ProgramFiles(x86)}\Windows Kits\10\bin\10.0.26100.0\x64\signtool.exe"
foreach ($tool in $client,$sdk) {
    $signature = Get-AuthenticodeSignature -LiteralPath $tool
    if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'O=Microsoft Corporation,') {
        throw "Untrusted signing tool $tool"
    }
}
if (!$env:ATD_SIGN_METADATA) { throw 'Set ATD_SIGN_METADATA to the path of your Azure signing metadata file.' }
$metadata = (Resolve-Path -LiteralPath $env:ATD_SIGN_METADATA).Path
$settings = Get-Content -LiteralPath $metadata -Raw | ConvertFrom-Json
if ($settings.Endpoint -notmatch '^https://[a-z0-9-]+\.codesigning\.azure\.net/?$' -or
    !$settings.CodeSigningAccountName -or !$settings.CertificateProfileName) {
    throw 'Expected a Microsoft signing endpoint, account and certificate profile.'
}
if ($Check) { return }
$file = (Resolve-Path -LiteralPath $Path).Path
if ((Get-AuthenticodeSignature -LiteralPath $file).Status -ne 'NotSigned') {
    throw "Refusing to overwrite an existing or invalid signature: $file"
}
& $sdk sign /fd SHA256 /tr http://timestamp.acs.microsoft.com /td SHA256 /dlib $client /dmdf $metadata $file
if ($LASTEXITCODE) { throw "Signing failed for $file" }
& $sdk verify /pa /all /tw $file
if ($LASTEXITCODE) { throw "Signature or timestamp verification failed for $file" }
