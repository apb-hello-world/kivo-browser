# Preview 33 — managing encrypted folder sync

Use **Kivo Settings → Sync** or the sync arrows in the toolbar of a connected profile. Existing Preview 31 folders work with this version. Use separate test profiles and keep an independent backup.

1. Choose a folder or select **Use passphrase…** for an existing connection. Save your passphrase somewhere safe. This preview cannot reset it.
2. On Windows, optionally check **Remember this device**. You can also enable it after connecting by entering the passphrase again. Kivo stores a wrapped key in this profile and uses Windows Credential Manager to unlock it. Anyone using this Windows account with access to this profile can resume sync.
3. Give each profile a recognizable name. After both profiles sync, each should list the other. Update times reflect folder writes. A listed profile may be offline. Linked attachment size excludes unreferenced files still in the folder. Recent activity covers this window only.
4. Restart Kivo. A remembered profile should reconnect automatically. **Pause and lock** stops sync across restarts until you resume or unlock manually. Local workspaces remain available.
5. **Forget this device** removes automatic unlock for this profile. An active session continues until paused or closed. **Disconnect folder** also removes the connection and leaves both local workspaces and folder contents intact. Neither action revokes access on another device.

## Testing recovery

With a disposable folder, take the drive offline, make a local edit and reconnect the same folder. Kivo retries with increasing delays of up to two minutes. **Sync now** retries immediately while connected and rechecks linked files. If the folder contains unexpected replica copies, preserve both versions and investigate before continuing. Avoid manually editing the encrypted files.

Run `python sync_race_test.py` after building. It holds two profiles at the point between local save and folder publication, then verifies that both drafts survive. It also disconnects the folder at that point and checks recovery after a retry. Finally it replaces a replica with an equal-length update and restores the old timestamp. Automatic sync must detect the change without a manual refresh.

See the [two-profile walkthrough](PREVIEW-31.md) for merge and conflict scenarios. Full attachment copies and local folders remain the scope of this preview. Pairing, remote revocation, key rotation and hosted providers are separate work.

## First launch after an upgrade

Packaging uses the prior staging directory from dist/stage.txt when available. Pass -PreviousStage to packaging/build.ps1 to choose a known baseline. A clean checkout has no baseline. A repeat build with the same Gecko ID tests restarts only.

The headless test seeds a temporary profile on the previous runtime, opens it on the candidate, then restarts the candidate. It leaves startup caches intact and checks the build transition, all 19 synthetic page addresses, workspace name, snapshot preference and bundled Web Compatibility extension. The reported seconds include browser automation and readiness checks.

Set KIVO_1PASSWORD_XPI to a signed 1Password package to also require background startup through tabs.query and windows.getCurrent during packaging. These checkpoints reflect 1Password 8.12.50.20. Temporary stage paths may lack desktop app trust. After installation, run the full test against the trusted install path to check that clicking the pinned button actually opens a popup on both launches.

~~~powershell
python first_launch_test.py $previousStage 'C:\Program Files\Kivo' --xpi $env:KIVO_1PASSWORD_XPI
~~~

Repeat --xpi for additional extensions. Supply only extension packages. The fixture does not import accounts, saved pages, cookies or extension storage. A passing retry does not clear a failed first launch. Save the original test output when investigating an intermittent failure.

For local machine upgrades, close Kivo and use the command below from a normal PowerShell session. Only Setup requests elevation. The optional XPI variable enables the extra extension checks.

~~~powershell
.\packaging\build.ps1 -Machine -Install
~~~

The local workflow compares every installed file with its staged copy, starts and quits a headless blank profile, then checks upgrade and restart in a different temporary profile. This keeps the initial runtime startup separate from the user's session. Standalone installers do not launch the browser. To retest an existing installation, add --verify-stage $stage --warmup to the Python command. Omit both flags when investigating unassisted first launch.
