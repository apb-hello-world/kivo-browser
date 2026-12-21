# Building Kivo

## Windows development build

Use PowerShell, Git, Python 3.10 or newer and MozillaBuild on Windows. Reserve a dedicated Firefox checkout. The build script modifies that checkout in place.

From a fresh checkout, prepare the upstream source once before running the build scripts. The installer, Firefox tree, browser profiles and sync folders are excluded from this repository.

```powershell
git clone --no-checkout --depth 1 https://github.com/mozilla-firefox/firefox.git firefox
git -C firefox fetch --depth 25 origin d1465cfe71183d702a80ed5c2897b87b83e9f5ba
git -C firefox checkout --detach FETCH_HEAD
```

Upstream [mozilla-firefox/firefox](https://github.com/mozilla-firefox/firefox/commit/d1465cfe71183d702a80ed5c2897b87b83e9f5ba) is checked out in `firefox` at that revision with 25 commits of history. MozillaBuild 4.2.1 is installed at `C:\mozilla-build`. Run PowerShell from this folder.

- `./build.ps1 -Bootstrap` prepares the toolchain cache and runs the artifact build.
- `./build.ps1` runs the regular build.
- Run `./build.ps1 -Fast` after editing frontend assets in `src/`. The script copies them into the Firefox tree and applies the browser hooks.
- Run `python tests/canvas_navigation_test.py` for a quick browser check. See the [test guide](../tests/README.md) for more coverage.

## Development launcher

Double-click **scripts/Launch Fly Mode.cmd**. On its first launch the local Nightly build opens 12 public sites in Web, Development, and Explore. Later launches use Firefox session restore in flows-profile. Older demo profiles are independent. Use public test pages only. This development snapshot retains browsing data and has no managed update channel.

## Windows packaging

With the Kivo Firefox artifact built under `firefox/obj-fly/dist/bin`, use Visual Studio 2022 C++ Build Tools, Python 3 and the NSIS toolchain under `.mozbuild/nsis`. From the project root run `.\packaging\build.ps1`. It stages a copy of the current artifact, applies branding and builds the installer. The Firefox application GUID is retained for extension compatibility. Windows registration, profile storage and link routing use Kivo identities.

After packaging, run `python packaging/check.py` to open a disposable desktop session and test HTML and HTTP handoff. This temporarily changes the staged profile and remoting names. Do not run it during packaging. The test creates a separate KivoTest profile.

## Apple Silicon

After the Windows build, review the changes in the Firefox checkout. Create `dist/` if needed and run `python packaging/mac_input.py`. This checks the Gecko revision and packages tracked browser assets, hook insertions, preferences and test helpers into `dist/kivo-mac.zip`. Review the archive before transferring it. The Mac build consumes a matching arm64 Firefox artifact and runs the extracted scripts beside the app.

See the [Mac build notes](history/PREVIEW-44.md#mac-development-build) for the artifact and directory layout. Signing and publishing are separate steps in the [release workflow](releases.md).
