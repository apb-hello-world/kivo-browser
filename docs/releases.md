# Kivo release workflow

Before signing a new Gecko base, follow the [Gecko input and privacy checks](security.md).
The release coordinator runs the [packaged browser baseline](../tests/gecko_baseline_test.py)
and [first-launch activation checks](../tests/beta_gate_test.py)
on each Windows stage and in the native Mac suite. Direct staging commands
can be checked separately using the [test guide](../tests/README.md).

See [Widevine for Kivo desktop](widevine.md) for open licensing and media
signing questions before advertising protected playback support.

Run from PowerShell in the trusted Windows checkout. The Mac must be logged
in for Keychain and Terminal. Verify the macdev host before connecting.
Use the same Windows signing account and Mac Developer ID as previous builds.
Keep the private manifest key in the Windows key store. The Mac receives
only the public verification key. GitHub Actions runs read-only checks.

```powershell
.\release.ps1 -Platform Both -Channel Preview -Version 44.2 -Draft -Plan
.\release.ps1 -Platform Both -Channel Beta -Version 1 -Draft -Plan
.\release.ps1 -Platform Windows -Channel Local -WindowsScope Machine
.\release.ps1 -Platform Mac -Channel Preview -Version 44.3 -Draft
.\release.ps1 -Platform Both -Channel Stable -Version 1.0.0 -Draft
```

Local builds produce unsigned Windows packages and a Developer ID Mac app.
Use the separate local staging commands for your installed browsers.
Preview, Beta and Stable require clean source, signed Windows installers and a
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

Preview and Beta use separate prerelease tags (`preview-` and `beta-`).
Stable tags use `stable-`.
The stable manifest channel is github for compatibility. Each target has
its own manifest and client selection by tag, prerelease status and complete
asset pair. The client scans up to 1,000 recent releases. Local builds
ignore GitHub. Anonymous checks cannot read private releases. No tokens ship
in clients. A signed channel requires an initial matching manual install.

## Beta distribution

1. Follow [What's new and Help](#whats-new-and-help) using the approved
   tag (for example `beta-1`). Check the displayed versions in the Windows
   resources, NSIS installer and Mac bundle. Review the signing inventory,
   [public key](../packaging/update-public.txt) and [distribution checks](security.md#installer-and-update-distribution).
   Plan mode only prints targets. It skips release checks and signing.
2. From the clean, reviewed commit on main, run the Beta example above
   without `-Plan` when ready to create a draft. Expect two signed Windows
   installers and one notarized Apple silicon ZIP, each with a manifest.
   Inspect the draft commit, prerelease flag, notes and six digests.
3. Test the exact draft files on disposable systems. Check signatures,
   fresh installation, first launch, update and restart. Cover Windows
   per-user and all-users installs, canceled elevation and uninstall with
   profiles preserved. On Mac check Gatekeeper and install in
   `~/Applications`. Exercise interrupted downloads, failed replacement,
   retry and recovery with a newer build. Use an earlier signed beta
   candidate for same-channel upgrade testing.
4. After approval, publish the verified draft. Published assets are
   immutable. Ship a correction under a fresh tag and higher build number.
   Confirm anonymous release discovery and download each real package.
   Verify the hashes and platform signatures again.
5. In the private website checkout import the approved notes first, then
   run `npm run downloads -- beta-1` with the published tag. Review the
   catalog and each platform link. Run `npm test` and `npm run build`,
   then deploy the reviewed page and Worker together when approved.
   Check `/download`, the release notes and a controlled invitation on
   both platforms before inviting testers. Use a fresh code per profile.
   Keep codes out of URLs and logs.

Removing a download from the site does not recall published binaries or
stop the browser update feed. An empty catalog pauses website invitations.

## Before Beta 1

The [light feature freeze](../CONTRIBUTING.md#beta-1-feature-freeze) starts at Preview 53.3. Track follow-up work in the [code quality review](code-quality.md).

- [x] Review code quality and reuse across Canvas, Float and the sidebar. Trace repeated fixes for card borders, scaling, playback controls, popover dismissal and focus to their shared causes.
- [x] Identify duplicated layout or event handling, fragile CSS overrides and inconsistent component patterns. Prioritize shared fixes with regression tests on Windows and macOS.
- [x] Verify the release candidate with the performance and release readiness checks.

### Local readiness rehearsal

The December 23 rehearsal used the working tree based on `26ed032dd2`
with Preview 53.12 branding. These are local results. Repeat the checks
using the exact packages selected for Beta 1.

The Windows runtime build was `20261223105610`. The Mac app build was
`20261223175700`. The 72 shared browser assets in the Windows package
matched the Mac input archive after line-ending normalization. The Mac
archive SHA-256 matched before and after transfer.

| Area | Result |
| --- | --- |
| Windows x64 | Gecko input inventory and signing tool preflight passed. A fresh runtime restored the test workspace, all 19 cards and the configured snapshot count on upgrade and restart. The runtime was unsigned. |
| Apple silicon | The app matched the reviewed Gecko base before customization and passed Developer ID verification after packaging. A local ZIP survived extraction, removal and reinstall with the same test workspace. Restart swapped a disposable copy of the prior app. |
| Shared tests | The 19 tests listed in [the Mac suite](../packaging/mac_suite.py) passed on both platforms, including first launch, private windows, canvas, Float, files, backups, Sync rejoin and recovery. |
| Windows file replacement | The [NSIS rehearsal](../tests/installer_files_test.py) reproduced leftover incoming files after an interrupted update. The corrected installer restored the previous files in both failure cases, retried, matched all 62 files in the full stage, and preserved an unrelated file on uninstall. Registry and shortcut operations were excluded. |
| Invitation | The [local integration test](../tests/beta_invitation_test.py) used the website's simulated inbox and two disposable Windows profiles. Opening the download page left the code usable. The first profile activated and reached onboarding. The second was rejected. The local changelog opened in Peek and the notification stayed dismissed on restart. |

### Private signed rehearsal

On December 23, 2026 a private snapshot based on `26ed032dd2` used
temporary Beta 1 branding. The release branch still needs final version
metadata and a clean review. No draft, public release or daily install
was made. The following are update build numbers.

| Package | Build | Observed result |
| --- | --- | --- |
| Windows per-user | `20261223184035` | Signed and timestamped. Restored all 19 test cards and the workspace from an earlier build and retained them on restart. |
| Windows all-users | `20261223184125` | Signed and timestamped. The same runtime passed a cold launch, earlier profile upgrade and restart. |
| macOS arm64 | `20261223182724` | Apple accepted the submission with zero reported issues. The ticket validated and Gatekeeper accepted the extracted app. The final ZIP restored a disposable workspace on reinstall. |

Both Windows installers contained valid timestamped uninstallers. All
43 runtime and launcher executables and libraries passed signature checks.
The 62 files in each extracted payload matched staging. Both extracts
passed the packaged Gecko and simulated activation tests.

One file rehearsal intermittently failed at the incoming runtime rename.
The [installer](../packaging/install_files.nsh) now retries that operation
for up to two seconds. Five consecutive runs passed with simulated temporary
and persistent obstructions, rollback, full replacement and selective
uninstall. The cause of the transient obstruction remains unknown.
The final installers were rebuilt and signed after that change.

The Mac suite passed the restart test using a disposable copy of a previous
app. The native Windows fixture waited for a delayed process exit. The
client accepted newer signed manifests for both Windows scopes and refused
the same and older builds. All three final packages passed hash, size,
scope, channel and update signature verification.

These packages predate the usage, sidebar drag, Widevine and Windows
Default Apps fixes.
Keep them as private rehearsal evidence only.

### Isolated installation follow-up

On December 23 the updated Windows build passed a fresh start, a profile
upgrade from `20261222232130` and a second launch with 19 cards and the
saved workspace intact. The file-only NSIS fixture verified 62 files,
failed replacements, recovery from a busy destination and selective
uninstall.

The [Windows Sandbox rehearsal](../tests/README.md#windows-sandbox)
used the signed packages above in separate offline guests. Both per-user
and all-users silent installs passed registration, Start menu shortcut,
HTML shell launch and rendering, HTTPS command forwarding, normal exit,
reinstall and selective uninstall checks. The recorded default choices,
profile registry and unrelated test file were preserved.

Two more offline guests used the installed launcher with a locally queued
signed Beta installer. Per-user `20261223182840` updated to `20261223184035`
and all-users `20261223183153` updated to `20261223184125`. With an exclusive
lock on the installer, the earlier browser still rendered the requested
HTML file and kept the update pending. After the lock was released, the
next launch applied the update, cleared the queue and rendered the file.
This covers local retry before installation. Download, user-initiated
restart and recovery from a defective build remain separate checks.

The HTTPS test used the verified launch command directly after Windows
could not dispatch the URI by explicit class. These guests had UAC
disabled. [RC 2](#beta-1-rc-2-signed-rehearsal) covered interactive
elevation and default-browser dispatch separately. The native
launcher fixture now checks the [Windows Settings target](https://learn.microsoft.com/en-us/windows/apps/develop/launch/launch-default-apps-settings)
for both registration scopes and an unregistered portable copy. Repeat
these checks on the final signed builds.

The updated Developer ID Mac ZIP passed extraction to a disposable
Applications directory, startup, removal, reinstall and test workspace
recovery. Separately, a temporary copy of the original notarized ZIP
matched its manifest hash. Adding the quarantine attribute to the ZIP
and extracting it preserved quarantine on the app. Deep code signature,
ticket and Gatekeeper checks passed. This simulated download did not
exercise a real browser download, a clean OS or the first-open dialog.

### December 23 Gecko upgrade rehearsal

The [new engine](security.md#december-23-engine-upgrade) passed all 20
shared browser tests plus frame input and live canvas panning on each
platform. The Windows stage used release input checks without Kivo code
signing. The Mac app used Developer ID and passed deep, strict signature
verification. It was not submitted for notarization.

Windows restored the same 19 cards and workspace after upgrading the
profile and restarting. Native updater, sidebar grid, installer rollback,
retry and selective removal checks passed, including comparison of all
62 files after replacement. The Mac tests exercised ZIP reinstall with
workspace recovery and a restart update from a disposable copy of the
previous signed build. An ad hoc Mac test timed out on exit over SSH.
It passed on repeat in the logged-in session, as did the signed suite.

On both systems the queued usage test received no usage reports on
either restart after opt-out and still received the deletion control.
The two 30-second idle samples per system only observed private requests
to the local fixture. Both recorded regular background service requests
and reported OpenH264 as the only plugin with a version.

### Beta 1 RC 2 signed rehearsal

On December 23, 2026 we tested private Beta packages from an isolated
snapshot of the working tree based on `26ed032dd2`, with Gecko at
`7126cdcb52a1a16f49217e9fbaab8791fe364406`. The snapshot set Beta 1
version fields and staged the corresponding update and MCP modules.
It has no published tag. These are the update IDs for the tested packages.

| Platform | Earlier Beta | RC 2 | Recovery result |
| --- | --- | --- | --- |
| Windows per-user | `20261223184035` | `20261223212921` | Launcher retried the signed installer and restored the missing browser archive. |
| Windows all-users | `20261223184125` | `20261223213329` | Same repair succeeded with the machine registration and profile registry intact. |
| macOS arm64 | `20261223182724` | `20261223212429` | Restart installed the stapled build and retained the prior app. Manual replacement of a damaged test copy recovered its workspace. |

The signed per-user runtime and Developer ID Mac app each passed 20
shared browser tests plus frame input and live canvas panning. Both
Windows stages and the Mac app matched all 73 browser assets and 28
hook insertions. The client verified the signed update manifests.

Each Windows installer matched its stage across all 62 files, including
43 signed binaries. Both installers and embedded uninstallers had valid
timestamped signatures. Both stages restored 19 cards and the saved
workspace after upgrading and restarting. The NSIS fixture passed failed
replacement, rollback, retry and selective removal checks.

Four [offline guests](../tests/README.md#windows-sandbox) covered fresh
installation and upgrade for both scopes. They passed registration,
HTML shell launch, HTTPS command forwarding, reinstall and uninstall.
Each upgrade first deferred a locked installer. After removing the old
browser archive in the guest and releasing the lock, the next launch
repaired the app, rendered the requested file and cleared the update
queue. The profile registry and unrelated file survived uninstall.

In a separate offline Windows Sandbox with UAC enabled, declining
elevation returned error 1223 and left no installation, profile,
shortcut or registration. Accepting elevation completed interactive
all-users setup and opened Default apps. After the tester selected Kivo,
Windows reported KivoURL for HTTP and HTTPS and KivoHTML for both file
extensions. The shell opened both URLs in Kivo with the expected arguments
and rendered both local HTML fixtures with their expected titles. Windows
also presented a first-open app picker. The guest closed during a repeat
HTTP check after all four targets had passed across two runs.

Apple accepted the submission with zero reported issues. The final ZIP
passed signature, ticket and Gatekeeper checks after extraction from a
copy with simulated quarantine. A temporary Applications directory
and fresh profile verified launch, removal and workspace recovery on
reinstall. A separate recovery test set aside a damaged copy of the
earlier app and installed the higher build from the stapled ZIP.

On a fresh macOS 27.3.1 arm64 VM, Safari downloaded the same signed ZIP
from a temporary server restricted to the guest. Safari unpacked Kivo
and Finder moved it to Applications. The standard first-open dialog
identified Safari and reported a successful Apple malware check. Choosing
Open reached the beta invitation screen without a security override.
Quitting and reopening returned to that screen without another warning.
No invitation was redeemed.

### Beta 2 backlog

- [ ] Check the effective Windows default browser. The Windows legacy UserChoice value still identified Edge. The effective
  association and shell dispatch both identified Kivo. The packaged
  synchronous default-status check reads only the legacy value and can
  therefore report the wrong status.
- [ ] Allow the native Mac Quit shortcut on the activation screen. Command-Q sent via UTM did not quit.
  The activation keyboard filter blocks that shortcut. Close window
  and the native Quit Kivo menu both worked.

The release owner accepted the [Gecko attribution gaps](security.md#release-decisions-still-open)
for limited Beta 1 on December 23, 2026.

### Beta 1 distribution

Beta 1 promotes the exact RC 2 packages listed above. The Windows launcher
retains the Beta 1 RC 2 resource label and the Mac bundle version is 54.0.2.
Both identify the release as `beta-1`. The local update tests began with
a verified package already available. Check the [hosted download path](#beta-distribution),
release discovery and controlled inbox flow before inviting testers.

### Beta 1.1

Beta 1 fails before contacting GitHub because the updater runs without a
DOM window. Users must install Beta 1.1 manually over Beta 1, keeping the
same Windows install scope or replacing the Mac app in Applications.
Keep the profile. Run the packaged Gecko baseline test on both platforms
to exercise the updater's own request function and check the live feed
and signed manifests before publishing.

On Windows, both application.ini files use the Kivo update build ID.
Reusing the upstream ID can leave the previous updater in Gecko's startup
cache when the installation path and profile stay the same. Test a replacement
at the same path without clearing caches, then restart again.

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
