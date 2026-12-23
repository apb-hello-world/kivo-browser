# Private key stays in the Windows user key store. The public key is installed
# with the application, never read from an incoming update.
param([Parameter(Mandatory)][string]$Stage,[switch]$Machine,[switch]$Sign,
      [string]$Installer,[switch]$StageUpdate,[switch]$Preview,[switch]$Beta,[switch]$MacArchive)
$ErrorActionPreference='Stop'
if(($Preview -and $Beta) -or (($Preview -or $Beta) -and !$Sign)){throw 'Choose one signed prerelease channel'}
if($MacArchive -and (!$Sign -or $Machine -or $StageUpdate)){throw 'Invalid Mac release options'}
$scope=if($MacArchive){'macos-arm64'}elseif($Machine){'machine'}else{'user'}
$channel=if($Beta){'beta'}elseif($Preview){'preview'}elseif($Sign){'github'}else{'local'}
$conf=Join-Path $Stage 'update.conf'
$keyChannel=if($Sign){'github'}else{'local'}
$name="Kivo.Update.v1.$keyChannel"
$kind=[Security.Cryptography.CngKey]
if(!$kind::Exists($name)){
    if($Installer -or $Sign){throw 'Missing update signing key'}
    $key=$kind::Create([Security.Cryptography.CngAlgorithm]::ECDsaP256,$name)
}else{$key=$kind::Open($name)}
$signer=[Security.Cryptography.ECDsaCng]::new($key)
function ConvertTo-KivoHex([byte[]]$Bytes){[BitConverter]::ToString($Bytes).Replace('-','')}
try {
    $public=ConvertTo-KivoHex ($key.Export([Security.Cryptography.CngKeyBlobFormat]::EccPublicBlob))
    if($Sign -and $public -cne (Get-Content "$PSScriptRoot/update-public.txt" -Raw).Trim()){
        throw 'Release key does not match the reviewed public key'
    }
    if(!$Installer){
        $version=[DateTime]::UtcNow.ToString('yyyyMMddHHmmss')
        [IO.File]::WriteAllText($conf,"KIVO1|$scope|$channel|$version|$public",[Text.Encoding]::ASCII)
        return
    }
    $config=[IO.File]::ReadAllText($conf)
    $version=$config.Split('|')[3]
    if($config -cne "KIVO1|$scope|$channel|$version|$public"){throw 'Update key or build mismatch'}
    $setup=Get-Item -LiteralPath $Installer
    if($setup.Length -lt 1 -or $setup.Length -gt 1GB){throw 'Package outside updater size limits'}
    if($MacArchive -and $setup.Name -cne 'Kivo-macos-arm64.zip'){throw 'Unexpected Mac archive'}
    if($Sign -and !$MacArchive -and (Get-AuthenticodeSignature $setup.FullName).Status -ne 'Valid'){throw 'Unsigned release'}
    $hash=(Get-FileHash $setup.FullName -Algorithm SHA256).Hash
    $data="KIVO1|$scope|$channel|$version|$($setup.Length)|$hash"
    $bytes=[Text.Encoding]::ASCII.GetBytes($data)
    $signed=$signer.SignData($bytes)
    if(!$signer.VerifyData($bytes,$signed)){throw 'Update signature verification failed'}
    $signature=ConvertTo-KivoHex $signed
    $manifest="$data|$signature"
    [IO.File]::WriteAllText("$Installer.manifest",$manifest,[Text.Encoding]::ASCII)
    if(!$StageUpdate){return}
    $base=if($Machine){$env:ProgramFiles}else{"$env:LOCALAPPDATA\Programs"}
    $installed=[IO.File]::ReadAllText("$base\Kivo\update.conf")
    $prior=$installed.Split('|')[3]
    if($installed -cne "KIVO1|$scope|$channel|$prior|$public" -or [long]$prior -ge [long]$version){
        throw 'Install a matching bootstrap build first, or stage a newer build.'
    }
    $folder="$env:LOCALAPPDATA\Kivo\Updates\$scope-$channel"
    [IO.Directory]::CreateDirectory($folder)|Out-Null
    $tmp=Join-Path $folder ([guid]::NewGuid().ToString()+'.part')
    $marker=Join-Path $folder 'pending'
    try {
        Copy-Item -LiteralPath $Installer -Destination $tmp
        if((Get-FileHash $tmp).Hash -ne $hash){throw 'Staging copy mismatch'}
        $target=Join-Path $folder "$hash.exe"
        if(!(Test-Path -LiteralPath $target)){[IO.File]::Move($tmp,$target)}
        elseif((Get-FileHash $target).Hash -ne $hash){throw 'Cached setup mismatch'}
        [IO.File]::WriteAllText($tmp,$manifest,[Text.Encoding]::ASCII)
        if([IO.File]::Exists($marker)){[IO.File]::Replace($tmp,$marker,"$tmp.bak")}
        else{[IO.File]::Move($tmp,$marker)}
        Write-Host "Kivo $version queued for next launch."
    } finally {
        foreach($path in @($tmp,"$tmp.bak")){if([IO.File]::Exists($path)){[IO.File]::Delete($path)}}
    }
} finally {$signer.Dispose();$key.Dispose()}
