# Kivo release workflow

Run from PowerShell in the trusted Windows checkout. The Mac must be logged
in for Keychain and Terminal. Verify the macdev host before connecting.
Use the same Windows signing account and Mac Developer ID as previous builds.
Keep the private manifest key in the Windows key store. The Mac receives
only the public verification key. GitHub Actions runs read-only checks.

```powershell
.\release.ps1 -Platform Both -Channel Preview -Version 44.2 -Draft -Plan
.\release.ps1 -Platform Windows -Channel Local -WindowsScope Machine
.\release.ps1 -Platform Mac -Channel Preview -Version 44.3 -Draft
.\release.ps1 -Platform Both -Channel Stable -Version 1.0.0 -Draft
```

Local builds produce unsigned Windows packages and a Developer ID Mac app.
Use the separate local staging commands for your installed browsers.
Preview and Stable require clean source, signed Windows installers and a
notarized Apple Silicon archive for the selected platforms. WindowsScope
defaults to Both and also accepts User or Machine. Keep the Mac awake and
approve any expected Keychain prompt. A Mac build runs the restart test
against a disposable copy of the previous installed version.

Without Draft or Publish the command builds only. Draft uploads only after
all selected targets succeed. It verifies the asset names and SHA-256
digests against GitHub. Inspect the draft before publishing it in GitHub.
Publish instead of Draft explicitly goes live after verification. Use a fresh
numeric dotted version for every release in a channel. Retain the printed
output directory on failure and inspect any existing draft before retrying.
Do not replace published assets. Only upload platform packages and their
matching manifests. Never upload update.conf, logs or the source overlay.

Preview tags use preview- and are prereleases. Stable tags use stable-.
The stable manifest channel is github for compatibility. Each target has
its own manifest and client selection by tag, prerelease status and complete
asset pair. The client scans up to 1,000 recent releases. Local builds
ignore GitHub. Anonymous checks cannot read private releases. No tokens ship
in clients. A signed channel requires an initial matching manual install.

## Windows signing

Signed builds check the runtime against [the signing inventory](../packaging/signing-inputs.json) before branding. When changing Gecko revisions, review executable and DLL hashes against the Mozilla artifacts. The entry for `Kivo.exe` uses the original `firefox.exe` hash. Preserve valid vendor signatures and sign only in staging.

For direct packaging, use `./packaging/build.ps1 -Sign` after configuring Azure Artifact Signing. Use Windows SDK 10.0.26100.0 x64 and .NET 10. Extract the verified Microsoft.ArtifactSigning.Client 1.0.151 NuGet package to `dist/sign-1.0.151` and NSIS 3.13 to `dist/nsis-3.13`. The NSIS version bundled with MozillaBuild lacks the uninstaller signing hook.

Set `ATD_SIGN_METADATA` to an absolute path outside the checkout containing Microsoft's signing metadata JSON with the region endpoint, account name and certificate profile. Use a verified Public Trust profile, grant the signing principal the certificate profile signer role and authenticate with Azure CLI. See [Microsoft's signing integration instructions](https://learn.microsoft.com/en-us/azure/artifact-signing/how-to-signing-integrations) for credential exclusions. Keep credentials outside the metadata. Run `./packaging/sign.ps1 -Check` to validate local tools and configuration without requesting a signature. This does not check Azure permissions. Signed builds verify the runtime, launcher, embedded uninstaller and final installer, and produce a separate `-Signed.exe` output.

See the [Windows updater tests](history/PREVIEW-40-UPDATES.md#tests) and [Mac signing notes](history/PREVIEW-44.md#developer-id-local-testing) for platform checks.

## Adding targets

Register an adapter in packaging/release.py TARGETS, with an optional named
group in GROUPS. Both means Windows and Mac. Give each direct-download
variant its own architecture, asset names, verification policy and manifest
scope. A package-managed target such as linux-arch-x86_64, linux-debian-amd64
or linux-rpm-x86_64 should build signed packages and repository metadata,
then use a separate publisher for its repository. Keep updates under the
system package manager for those builds. No Linux packages are built yet.

## What's new and Help

1. Prepend a reviewed entry to `docs/updates.json` for a new release. Use the exact
   tag (for example `preview-49.3`), a short title and user-facing changes. Keep
   earlier entries and use plain text. Group bullet lists in `changes` by
   New features, Improvements, Bug fixes, Security fixes and Performance.
   Omit empty categories. The website and GitHub release use these same headings. Set `installedRelease` in
   `src/platform/KivoUpdate.sys.mjs` to match. Review Help for changed features,
   menu paths, supported platforms and account setup.
2. Run `python packaging/changelog.py` and include the generated `CHANGELOG.md`.
   Run `node tests/release_test.mjs`. Draft and publish commands check the tag
   before building and pass the reviewed notes to GitHub. Build timestamps are
   still used by the installer. Never edit a published tag to point to a new build.
3. In the private website checkout run
   `npm run notes -- ../CardBrowser/docs/updates.json`. Review the staged
   `/updates#preview-49.3` (substitute the current tag), search, and Help.
   Commit the reviewed website snapshot. Coordinate website publication with
   the browser release so that the deep link works when users receive the build.
   No website deployment is triggered by the browser release command.
4. For a local smoke test start the website on 127.0.0.1:4173, build the
   development runtime, then run `python tests/installed_notice_test.py`.
   The test uses isolated profiles. Installed builds default to kivo-browser.app.
   Only local testers running the site should enable the boolean preference
   `cardbrowser.updates.localWebsite`. Clear it after testing.

The notice appears once per profile on first launch of a newer build with
a different release tag. A completed onboarding profile predating this marker
gets the notice on migration. New profiles record their starting build silently.
