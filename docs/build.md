# Building Kivo

## Windows development build

Use PowerShell, Git, Python 3.10 or newer and MozillaBuild on Windows. Reserve a dedicated Firefox checkout. The build script modifies that checkout in place.

From a fresh checkout, prepare the upstream source once before running the build scripts. The installer, Firefox tree, browser profiles and sync folders are excluded from this repository.

```powershell
git clone --no-checkout --depth 1 https://github.com/mozilla-firefox/firefox.git firefox
git -C firefox fetch --depth 25 origin 7126cdcb52a1a16f49217e9fbaab8791fe364406
git -C firefox checkout --detach FETCH_HEAD
```

Upstream [mozilla-firefox/firefox](https://github.com/mozilla-firefox/firefox/commit/7126cdcb52a1a16f49217e9fbaab8791fe364406) is checked out in `firefox` at that revision with 25 commits of history. MozillaBuild 4.2.1 is installed at `C:\mozilla-build`. Run PowerShell from this folder.

- `./build.ps1 -Bootstrap` prepares the toolchain cache and runs the artifact build.
- `./build.ps1` runs the regular build. By default it uses the [reviewed Mozilla task](../packaging/check_gecko_inputs.py) for the pinned source. An explicit `MOZ_ARTIFACT_TASK` overrides this for development. Release staging still verifies every native input.
- Run `./build.ps1 -Fast` after editing frontend assets in `src/`. The script copies them into the Firefox tree and applies the browser hooks.
- Run `python tests/canvas_navigation_test.py` for a quick browser check. See the [test guide](../tests/README.md) for more coverage.

## Restart into a local Windows update

For testing in an existing machine-wide Kivo installation on the `local` channel, run these commands from the project root after reviewing the changes.

```powershell
.\build.ps1 -Fast
.\packaging\build.ps1 -Machine -StageUpdate
```

The first command builds the development runtime. The second packages Kivo, runs the upgrade checks when a previous stage exists and queues a signed local update. Leave Kivo running. Within about 15 seconds, look for **Kivo update ready** in Cards sidebar activity. Choose **Restart now** and approve the Windows prompt when ready. A queued update also applies on the next full launch.

Use the installed `Kivo.exe` launcher for this workflow. Opening `firefox/obj-fly/dist/bin/firefox.exe` directly bypasses Kivo's launcher and update handling. Local updates require a matching installation scope, channel and local signing key. Omit `-Machine` for a per-user local install. See [staged Windows updates](history/PREVIEW-40-UPDATES.md) for details.

## Development launcher

Double-click **scripts/Launch Fly Mode.cmd**. On its first launch the local Nightly build opens 12 public sites in Web, Development, and Explore. Later launches use Firefox session restore in flows-profile. Older demo profiles are independent. Use public test pages only. This development snapshot retains browsing data and has no managed update channel.

## Windows packaging

With the Kivo Firefox artifact built under `firefox/obj-fly/dist/bin`, use Visual Studio 2022 C++ Build Tools, Python 3 and the NSIS toolchain under `.mozbuild/nsis`. From the project root run `.\packaging\build.ps1`. It stages a copy of the current artifact, applies branding and builds the installer. The Firefox application GUID is retained for extension compatibility. Windows registration, profile storage and link routing use Kivo identities.

After packaging, run `python packaging/check.py` to open a disposable desktop session and test HTML and HTTP handoff. This temporarily changes the staged profile and remoting names. Do not run it during packaging. The test creates a separate KivoTest profile.

## Apple Silicon

After the Windows build, review the changes in the Firefox checkout. Create `dist/` if needed and run `python packaging/mac_input.py`. This checks the Gecko revision and packages tracked browser assets, hook insertions, preferences and test helpers into `dist/kivo-mac.zip`. Review the archive before transferring it. The Mac build consumes a matching arm64 Firefox artifact and runs the extracted scripts beside the app.

Use Python 3.10 or newer on the Mac. The release coordinator uses
`Developer/macdev/repos/kivo/engine-7126cdcb.noindex` under the build
user's home directory. Each revision has a separate engine directory.
Verify the [Mozilla inputs](security.md#inputs-and-package-contents)
and copy the app from the read-only mounted DMG to `ARM.app` inside
that directory. Place the reviewed overlay in a fresh sibling directory
ending in `.noindex`. Extract it and run `python3 mac_build.py` there.
Use the logged-in session for Developer ID signing. See the
[release workflow](releases.md) for signing and distribution.
