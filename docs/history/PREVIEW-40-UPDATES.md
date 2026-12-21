# Staged Windows updates

Install the bootstrap version once with Kivo closed. Launch from Start, the desktop shortcut or the registered browser handler. Directly starting runtime/Kivo.exe bypasses the launcher.

## Local developer workflow

Staging packs Gecko and browser resources into `runtime/omni.ja` and `runtime/browser/omni.ja` after Kivo branding and before generating the uninstall manifest. Native binaries, policies and external configuration stay loose. Keep the resource rules in `packaging/omni.py` aligned with Gecko's OmniJarSubFormatter when upgrading the engine.

Set `KIVO_1PASSWORD_XPI` to a signed extension package for the cold upgrade test. It checks extension initialization in a disposable profile before running any warmup on the candidate. A trusted installation is still needed to verify the desktop-connected popup.

From this checkout, run the following in PowerShell with Kivo open.

```powershell
.\build.ps1 -Fast
.\packaging\build.ps1 -Machine -StageUpdate
```

Use the same Windows account that built the bootstrap. Leave off -Machine for a per-user installation. The staging switch runs the normal packaging checks and queues the installer for the matching local installation. It does not close a window or run Setup. Use -Install only for a bootstrap or manual repair.

Within about 15 seconds a regular browser window should show an update in Cards sidebar activity. Dismiss hides the notice for this session. The installer stays queued. Restart now requests a normal quit of the profile and reopens it through the launcher. Finish work in any other running profiles before updating. Launching another link or profile while Kivo is still running defers installation.

After an explicit restart the launcher waits up to 15 seconds for remaining runtime processes and file locks to clear after the parent exits. If Kivo is still busy, the sidebar explains how to finish the update on a full exit. Ordinary link launches do not wait for this timeout.

Windows requests elevation for a machine install. Canceling elevation leaves the package queued. Setup extracts to a temporary directory first and attempts to restore the previous files on a swap failure. Profiles are outside the install directory. A power interruption during the swap may require rerunning Setup.

Queued installs use the progress page only and close automatically. The current launcher passes `/UPDATE`. The previous local machine launcher uses `/S` with a hash-named package, which the installer also recognizes. Manual silent installations outside the queue stay silent.

After a successful swap the new launcher starts a blank headless Kivo window under a unique temporary profile before restoring the real profile. This prepares the newly installed runtime for extensions. The preparation process and its children have a 20-second limit. This step first runs on the update after the new launcher is installed. A stalled 1Password toolbar action on a changed build can offer recovery after one unanswered click. Reloading still requires confirmation.

Run `python tests/update_native_test.py` on the Windows build machine to test deferred launch, delayed shutdown, installer handoff and queue cleanup in a temporary per-user installation. The fixture installer only replaces a test configuration file. Use `python tests/update_restart_test.py <stage>` separately to check the sidebar and profile restart.

## GitHub release workflow

Use the [release coordinator](../releases.md) to publish matching installer and manifest pairs. Stable uses the github channel. Preview uses a separate signed channel. New builds look up the newest matching release for their installation scope.

- All users use KivoSetup-AllUsers-Signed.exe and KivoSetup-AllUsers-Signed.exe.manifest.
- Current user uses KivoSetup-Signed.exe and KivoSetup-Signed.exe.manifest.

Release builds check anonymously at startup and about every four hours while running. A private repository needs a separate public distribution location or a future authenticated provider. Local builds do not contact GitHub. No GitHub token ships in Kivo.

The build account's Windows key store holds separate nonexportable P-256 keys for local and GitHub manifests. Keep the signing account and machine stable. Migrating builders or replacing a lost key requires a trusted manual bootstrap. Do not publish a release from a fresh builder without checking the pinned public key against the previous release. These keys are independent of Windows Authenticode. Each signature covers the channel, scope, UTC package timestamp, file size and SHA-256 of the final installer. The installed update.conf pins the verification key. The launcher verifies the manifest and hashes the installer again before requesting Windows installation. Keep the build clock accurate. Older and equal timestamps are ignored.

Staged files reside under %LOCALAPPDATA%\Kivo\Updates in a scope and channel subdirectory. To abandon a bad queue, remove its pending marker while Kivo is closed. Never use a downloaded update.conf as a trust source.

## Tests

Run `python tests/update_test.py <local-machine-stage>` on the build host to exercise the real module with fixture bytes. The test checks tampering, version ordering, installation scope, download validation and marker publication without running the fixture. A live release test additionally requires a publicly accessible release and a matching signed bootstrap.
