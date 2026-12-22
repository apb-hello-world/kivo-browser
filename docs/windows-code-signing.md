# Signing a Windows app with Microsoft Artifact Signing

This is the Authenticode workflow we use for Kivo releases. Microsoft manages the signing key in Azure. You sign your finished EXE, DLL or installer from PowerShell, and Windows can show your verified publisher name.

## 1. Set up Azure once

1. Check [Microsoft’s eligibility requirements](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart) and [pricing](https://azure.microsoft.com/en-us/pricing/details/artifact-signing/). Individual Public Trust applicants currently need to be in the US or Canada. Organizations have a wider list of supported countries.
2. In the [Azure portal](https://portal.azure.com/), create an **Artifact Signing account**. Note its name and regional endpoint.
3. Under **Access control (IAM)**, assign yourself **Artifact Signing Identity Verifier**. Submit a public identity validation request. For an individual, use an Individual billing account and make sure the legal name and address match your ID.
4. After approval, create a **Public Trust** certificate profile using that identity. For software distributed to the public, avoid the similarly named **Public Trust Test** profile.
5. Grant the account that will run the signing command **Artifact Signing Certificate Profile Signer**, scoped to that profile.

## 2. Install the tools on Windows

These are the x64 versions used for Kivo. Keep SignTool and the signing DLL on the same architecture.

- [Windows SDK](https://developer.microsoft.com/windows/downloads/windows-sdk/) with Signing Tools. The example uses SDK 10.0.26100.0.
- [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli-windows) and the [.NET 10 x64 Runtime](https://dotnet.microsoft.com/download/dotnet/10.0).
- [Microsoft.ArtifactSigning.Client 1.0.151](https://www.nuget.org/packages/Microsoft.ArtifactSigning.Client/1.0.151). Download the NuGet package, open it as a ZIP and extract the entire package to `C:\Tools\ArtifactSigning`. This version targets .NET 10. With another version, check its bundled `*.runtimeconfig.json`.

## 3. Configure the signing profile

Save this as `metadata.json` in your working directory. Replace both names and use [the endpoint for your signing account’s region](https://learn.microsoft.com/en-us/azure/artifact-signing/how-to-signing-integrations). The example uses East US.

```json
{
  "Endpoint": "https://eus.codesigning.azure.net",
  "CodeSigningAccountName": "your-signing-account",
  "CertificateProfileName": "your-public-trust-profile"
}
```

Keep passwords, tokens and private keys out of this file. Sign in through Azure CLI with the identity you gave signing permission.

## 4. Sign and verify a file

Open PowerShell in the directory containing `metadata.json` and your finished app. Adjust the paths as needed.

```powershell
az login
if ($LASTEXITCODE) { throw 'Azure sign-in failed' }

$tool = "${env:ProgramFiles(x86)}\Windows Kits\10\bin\10.0.26100.0\x64\signtool.exe"
$dll  = 'C:\Tools\ArtifactSigning\bin\x64\Azure.CodeSigning.Dlib.dll'
$meta = (Resolve-Path '.\metadata.json' -ErrorAction Stop).Path
$file = (Resolve-Path '.\MyApp.exe' -ErrorAction Stop).Path

if ((Get-AuthenticodeSignature -LiteralPath $file).Status -ne 'NotSigned') {
    throw 'Check the existing signature before signing this file.'
}

& $tool sign /fd SHA256 /tr http://timestamp.acs.microsoft.com /td SHA256 /dlib $dll /dmdf $meta $file
if ($LASTEXITCODE) { throw 'Signing failed' }

& $tool verify /pa /all /tw /v $file
if ($LASTEXITCODE) { throw 'Signature or timestamp verification failed' }
```

Check the publisher in the verification output or right-click the file and open **Properties → Digital Signatures**. Keep the timestamp flags. Microsoft issues short-lived signing certificates, and the timestamp lets Windows verify when the file was signed.

## 5. Package in the right order

1. Finish building the app and embedding its icons and version information.
2. Sign and verify your own EXEs and DLLs. Preserve valid vendor signatures.
3. Build the installer from those signed files. If it embeds an uninstaller, sign that during packaging. Kivo uses NSIS 3.13 with its uninstaller signing hook.
4. Run the same signing and verification commands on the final installer. Generate release hashes afterward. Rebuilding or editing signed files can invalidate their signatures.

If signing fails with **403**, check the Azure tenant selected by `az login`, the regional endpoint and the signer role on the profile. If SignTool cannot load the DLL, first check the SDK path, x64 architecture and .NET runtime.
