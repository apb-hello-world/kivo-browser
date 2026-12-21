# Preview 44 · Apple Silicon and self-hosted storage

## Preview 44.1

The browser accepts HTTPS vault URLs on other domains. The pilot server still
requires a trusted Tailscale Serve identity over a private socket. Keep it
private. A different deployment needs an authenticated gateway that strips
client-supplied identity headers and supplies verified identity to the service.

During pairing, the unlocked device can open Review pairing from the sidebar
or popup. Enter the eight characters and compare all six groups before
approval. The joining device can opt into settings, Library and extensions
during merge. Review Library matches and extension permissions before applying.
Existing profiles retain their provider choices.

The Mac header keeps the Firefox sidebar control in the navigation cluster.
Replay onboarding to test small trackpad movements and Option hints. Fresh
profiles skip Firefox's pre-onboarding notice without recording acceptance.

## Test storage

Back up the source folder and keep the current recovery key separately. Start with a disposable profile and vault. Use a separate test vault for a NAS trial. Never share the live browser profile.

1. Finish syncing on all devices, then pause the other profiles. On the unlocked source choose Settings → Sync → Copy to Kivo Cloud. Enter a fresh address such as `https://server.tailnet.ts.net:8443/v1/home-test`. Use a name of 1–48 lowercase ASCII letters, digits or hyphens.
2. Review the destination and choose Copy and switch. Kivo copies the current encrypted generation, checks the ciphertext and publishes the header last. The original remains an independent snapshot. Historical generations, pairing requests and answers stay behind. Keep other clients paused on the old storage. If interrupted, inspect the destination and use a fresh name for another attempt.
3. On a fresh profile choose Use self-hosted Kivo Cloud → Connect another device → Pair with device and enter the same address. Approve on the source and compare both screens. Review the merge. A passphrase is also supported. Mac automatic unlock is pending.
4. Check a note, attachment and bookmark in both directions. To test migration back, pause peers and use Copy to folder on the unlocked Cloud profile. Select a new empty folder, such as a mounted NAS share. Never resume both copies as the same live vault. Switching one profile does not redirect others.

## Mac development build

Run the Windows fast build first to apply hooks in the separate Firefox checkout. Verify the diff there and review the overlay before transfer. With Gecko revision `d1465cfe71183d702a80ed5c2897b87b83e9f5ba`, Mozilla CI's macosx64-aarch64-opt task was `Evw98WNhRKyFH8ilfHgJ3Q`. Verify target.dmg against target.checksums and check for an arm64 executable. Extract the original bundle as ARM.app in the dedicated build directory on Mac. The generic macosx64-opt task was Intel-only.

Run `python packaging/mac_input.py` on Windows. Transfer dist/kivo-mac.zip alone, compare SHA-256, and unzip into a fresh sibling directory of ARM.app on the Mac. Run `python3 mac_build.py` inside it. Verify both executables and the ad hoc signature. Run with Python 3.9 or newer:

```sh
python3 -c 'import demo; demo.EXE=demo.ROOT/"Kivo.app/Contents/MacOS/Kivo";exec(open("sync_trust_test.py").read())'
```

For a cross-device check run `python tests/sync_cloud_test.py publish URL` on Windows with KIVO_TEST_STAGE set to the packaged directory and a new /v1/smoke-… URL. Run `python3 sync_cloud_test.py join URL` in the Mac build directory. These tests leave disposable ciphertext on the server.

Keep the previous app for rollback. Replace the bundle only while closed and check `codesign --verify --deep --strict Kivo.app`. This local build uses ad hoc signing. It has no public update feed or Developer ID notarization.

## Private Mac updates

Keep the installed bundle at `~/Applications/Kivo.app`. Changing paths can select a fresh Firefox profile. Build in a fresh directory ending in `.noindex` to avoid duplicate Spotlight results. Keep a copy of the previous build for tests. From the new build directory run `python3 mac_update_test.py ../previous.noindex/Kivo.app` with a previous updater-capable build, then `python3 mac_stage.py` while the installed app is running. Use only trusted builds made on this Mac. Ad hoc signatures check integrity and do not attest publisher identity.

The sidebar checks every 15 seconds. Restart now waits for exit and relaunches the same profile. Dismiss leaves the queue for next launch. Quit all profiles for replacement. The launcher verifies the newer bundle, swaps directories atomically, and keeps the prior build in `~/Applications/.KivoUpdates.noindex/Next.app` until the next staging. Check the build stamp in `Contents/Resources/kivo-build` and the profile's compatibility.ini. Keep test apps out of Launch Services.

Windows-specific global hotkeys and the Windows MCP bridge are outside this build.

## Developer ID local testing

For a Developer ID preview, use a fresh build directory ending in .noindex.
Run `python3 mac_build.py --developer-id` on the Mac with one valid Developer
ID Application identity in the login keychain. Approve signing only for this
build. No key export is required. Inspect the signing inventory and run
`python3 canvas_paste_test.py` and the isolated trust tests before staging.
Run `python3 mac_stage.py` from the verified build directory. After switching,
the signed launcher and staging tool require a matching Developer ID team.
Future updates to that installation must use the signed build command too.

This is a local test build. Notarize and test Gatekeeper separately before
external distribution.

## Notarize the tested Developer ID build

Use the Mac's logged-in Terminal session for interactive Keychain operations.
Once per Mac, set up the local profile with Apple's secure password prompt.
Generate an app-specific password at [Apple Account](https://account.apple.com).
Never pass that password on the command line or through SSH.

```sh
xcrun notarytool store-credentials Kivo-Notary --apple-id "$APPLE_ID" --team-id "$TEAM_ID" --validate
```

From the fresh signed build directory run `python3 -u mac_notary.py --submit`.
This uploads a private ZIP of Kivo.app to Apple's notary service. Leave the
original signed app unchanged. If the wait times out, run
`python3 -u mac_notary.py` to resume from distribution/submission.json.
Review distribution/notary-log.json for errors and warnings. Only use
`distribution/Kivo-<build>-arm64.zip` after the final verification succeeds.
The submission ZIP predates stapling. Test the final download on a clean Mac.

## Mac tester and release signing checklist

The current launcher and staging queue are for locally built previews only.
Before sending builds to testers outside the Mac App Store:

1. Obtain a [Developer ID Application certificate](https://developer.apple.com/help/account/certificates/create-developer-id-certificates/) on the Mac. Keep its key in the Mac Keychain. Preserve the preview bundle identifier across upgrades.
2. Inventory the runtime, frameworks, helper apps and launcher. Review each process's Gecko entitlements, including JIT requirements. Sign nested code first and the outer app last with hardened runtime and a secure timestamp. Verify the team identity of the running Firefox executable as well as the launcher.
3. Follow [Apple notarization](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution/). Submit the distribution archive with notarytool, review the result, staple and validate the app, then test the downloaded package with Gatekeeper on a clean Mac.
4. Test [1Password additional browsers](https://support.1password.com/additional-browsers/?mac=) with the signed app in Applications. Verify actual desktop unlock after cold launch and upgrade. Keep this separate from the notarization check.
5. Require the expected signing team and bundle identifier for release updates. Verify a signed release manifest and artifact digest before staging. Keep ad hoc queues separate from release builds.
