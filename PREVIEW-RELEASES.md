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

## Adding targets

Register an adapter in packaging/release.py TARGETS, with an optional named
group in GROUPS. Both means Windows and Mac. Give each direct-download
variant its own architecture, asset names, verification policy and manifest
scope. A package-managed target such as linux-arch-x86_64, linux-debian-amd64
or linux-rpm-x86_64 should build signed packages and repository metadata,
then use a separate publisher for its repository. Keep updates under the
system package manager for those builds. No Linux packages are built yet.
