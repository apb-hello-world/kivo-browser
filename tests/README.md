# Testing Kivo

For Cloud account changes, install the dependencies from the sibling Cloud Dockerfile in your test environment and build the local browser runtime. Run `python tests/cloud_accounts_test.py ../kivo-cloud` for the password-only and administration workflows. Add `--factors` to exercise QR enrollment, code reuse rejection, password reset, authenticator sign-in, recovery code replacement and disabling two-factor authentication. Both modes use temporary profiles and a loopback server.

Run these commands from the repository root. The Python browser tests are individual scripts. Some launch windows, require specific fixtures or exercise installers. Choose the scripts relevant to the change.

## Checks without a browser build

```sh
python packaging/check_source.py --tests
python -m compileall -q packaging tests
```

The source check parses browser scripts with Node, checks asset names, build references and local guide links, and verifies Mac test inputs and release tags. With `--tests` it also exercises release selection, merge ordering, history limits, conflict routing and canvas geometry. Run a single suite with Node, for example `node tests/canvas_geometry_test.mjs`. Compilation checks Python syntax. The [CI workflow](../.github/workflows/release-checks.yml) also verifies release plans without publishing.

## Browser checks

### Packaged Gecko baseline

Use an existing, trusted Windows package for the [security and privacy checks](../docs/security.md).
The test needs the preferences and policy shipped in the package.

```powershell
$env:KIVO_TEST_STAGE = Get-Content dist/stage.txt
python -B tests/gecko_baseline_test.py
```

On Mac, use Python 3.10 or newer in the logged-in session. Run
`python3 gecko_baseline_test.py` beside the built app and the
extracted test helpers. Both runs start a loopback page and a disposable
profile with Marionette's recommended preference overrides switched off.
The automation permission applies only to the test process.

For an optional network sample, run `python -B tests/gecko_network_audit.py --seconds 30`
with the same Windows stage, or `python3 gecko_network_audit.py --seconds 30`
beside the Mac package. Allow two intervals plus startup. Normal browser
services can contact external hosts. The script reports destination names,
known usage ping categories and counts for this disposable profile. Review
the report locally before sharing it. Timing and remote configuration vary,
so host counts are diagnostic and are excluded from the release gate.

Run `python -B tests/gecko_lifecycle_audit.py STAGE --seconds 25` for fresh
activation and restart. Add `--previous PREVIOUS_STAGE` to seed the disposable
profile on an earlier build. On Mac run the script beside the staged app
using `Kivo.app` for the package path. Only redemption is simulated.
The sampler skips the tour and writes destination summaries through the
quit-granted notification. Earlier builds can still contact telemetry
services. Review the [sampling limits](../docs/security.md#signed-candidate-observations).

For the optional process-level check, install `psutil` in a test environment
and add `--sockets` to the lifecycle command. The audit samples the test
browser and its children and compares addresses with that profile's DNS
cache in memory. The report contains counts and candidate hosts. Shared
addresses remain ambiguous. Check for denied access or missing samples
before drawing conclusions.

Run `python -B tests/gecko_usage_test.py STAGE` on Windows or
`python3 gecko_usage_test.py Kivo.app` on Mac. A loopback collector seeds
a usage retry in a disposable profile, then checks that opting out stops
the retry while deletion requests still arrive.

Run `python -B tests/sidebar_order_test.py` with the same Windows stage or
`python3 sidebar_order_test.py` beside the Mac app. The test drives the
pointer through row reordering, Escape, Shift-drag parenting and group
membership changes, then checks the saved order after restart.

Run `python -B tests/card_input_test.py` with the same Windows stage or
`python3 card_input_test.py` beside the Mac package to check frame and
top-level pointer input before and after navigation. This requires a
package containing the current CardInput module.

### Windows Sandbox

Run `python -B tests/windows_sandbox.py DIRECTORY` on a Windows host with
Node and Windows Sandbox. Supply a directory containing both signed beta
installers and their adjacent manifests. The generator verifies the pairs
and timestamps, then prints a new directory under `dist`. It does not
run either installer on the host.

Open `user.wsb` and wait for the final uninstall result in
`user/result.txt`. Close that guest, then repeat with `machine.wsb` and
`machine/result.txt`. Discard the guests afterwards. The payload is
read-only and each guest has a separate writable results folder. The guest
checks the hash, installation, reinstall, shortcut, registry entries,
handler commands and selective uninstall with networking and clipboard
sharing disabled. A missing report or an incomplete run is inconclusive.
Use fresh configurations for repeat runs.

For an additional update run, use
`python -B tests/windows_sandbox.py DIRECTORY --upgrade-from EARLIER_DIRECTORY`.
Both directories must contain signed pairs on the same channel. Start
each generated guest separately as above. The guest installs the older
package, queues the newer signed one, holds its file open exclusively for
one launch, then releases it. It moves the old browser archive aside in
the guest and checks that the next launch repairs the runtime, opens the
HTML fixture, preserves the profile registry and clears the queue. This
starts after download.

On Mac, run `python3 mac_reinstall_test.py --notarized` in the dedicated
build directory after stapling. Repeat with `--recover-from /path/to/earlier/Kivo.app`
using an earlier stapled app on the same channel. This second run saves a
workspace, removes the executable from the temporary copy, sets that copy
aside and verifies the workspace after installing the newer signed ZIP.

The HTML test uses the registered shell class and waits for a local page
title. The HTTPS test checks the registered command and calls it directly,
then checks the target received by the runtime. Neither changes defaults.
Check interactive setup, refusal of elevation and dispatch through a
user-selected default separately in a disposable environment with UAC.
Never run the guest script on the host.

For the interactive check, decline the all-users prompt once and check
for leftover files, shortcuts and registrations. Run setup again, accept
elevation and select Kivo in Default apps. Check the effective ProgIDs
with `AssocQueryStringW` and open HTTP, HTTPS, .htm and .html through
the shell without specifying an executable or class. Handle any first-open
pickers in the guest. Verify the URL forwarded to the runtime and the
title of each local page, then close Kivo between trials. A legacy
`UserChoice` entry can still point to the previous browser.

### Beta readiness

Set `KIVO_TEST_STAGE` as above for the packaged Windows tests. For the
installer test, use a package with the generated `update.conf`. Running
`stage.py` alone stops before that packaging step. The activation
test simulates responses. The separate invitation test needs the private
website checkout built with Node 24. It starts a temporary loopback server
with an empty in-memory database, bridges the browser request to that
server and uses its simulated outbox. No production credentials are needed.

```powershell
python -B tests/beta_gate_test.py
python -B tests/beta_invitation_test.py ../kivo-website
python -B tests/installer_files_test.py --stage $env:KIVO_TEST_STAGE
python -B tests/update_native_test.py
```

The file test needs NSIS 3.13 in `dist/nsis-3.13`. It uses the production
file operations with a fixed temporary destination. Omit `--stage` to run
only the small replacement and rollback fixtures. For the update notice
test, start the matching website preview on port 4173 and run
`python -B tests/installed_notice_test.py`.

On Mac, run `python3 mac_reinstall_test.py` inside the dedicated
`.noindex` build directory after Developer ID signing. The test extracts a
local archive twice and checks that a temporary profile retains its
workspace. After notarization use `python3 mac_reinstall_test.py --notarized`
to repeat from the final distribution ZIP with ticket and Gatekeeper checks.
Neither command submits anything to Apple for notarization.

### Development builds

Build the [Windows artifact](../docs/build.md) first. The shared [launcher](demo.py) locates the executable and [storage harness](storage_test.py) connects to a test browser. These examples use disposable profiles.

```powershell
$env:MOZ_HEADLESS = '1'
python tests/canvas_navigation_test.py
python tests/canvas_pan_test.py
python tests/canvas_selection_test.py
python tests/card_groups_test.py
python tests/group_connections_test.py
python tests/canvas_controls_test.py
python tests/canvas_item_test.py
python tests/canvas_previews_test.py
python tests/canvas_shortcuts_test.py
python tests/files_test.py
python tests/file_playback_test.py
python tests/float_workspace_test.py
python tests/float_handoff_test.py
python tests/sidebar_grid_test.py
```

### Sync deletion and recovery

The file playback test uses FFmpeg to generate a silent MP4 unless you pass an existing local MP4 path. It runs with muted playback in a disposable profile and checks Canvas, File Info, Float, and Ctrl+T.

Run `python -B tests/sync_test.py` for discovery, unrelated edits and **Keep everywhere** while a protected card awaits a closure decision. With the Kivo Cloud test dependencies installed, run `python -B tests/cloud_handoff_test.py ../kivo-cloud` for both link directions, **Close here** and automatic closure of a selected page against a disposable loopback server. Run `python -B tests/sleep_playback_test.py` for actual playback protection and `python -B tests/handoff_test.py` on Windows for the sidebar and Canvas menus, opening the existing card and opening a separate copy.

Run these after changes to sync, Library storage or recovery. Use disposable profiles and an encrypted temporary vault only.

```powershell
node tests/sync_merge_test.cjs
python -B tests/split_sync_test.py
python -B tests/sync_workspace_removal_test.py
python -B tests/library_sync_test.py
python -B tests/settings_sync_test.py
python -B tests/scoped_library_test.py
```

The fast merge check replays a stale copy, a deletion and an explicit restore in every arrival order. The browser tests cover both workspace removal choices, Places bookmarks and a third profile that restarts offline with a deleted bookmark still in its Library. Its unrelated addition and a copy in another container must survive. The deleted bookmark, Read Later flag and cleared visits must stay gone through two more sync rounds and another restart.

The Windows release runner and Mac browser suite use `SYNC_DELETION_TESTS` in [mac_suite.py](../packaging/mac_suite.py). The iOS simulator suite runs `KivoUITests/testSyncDeletionAndRecovery` with synthetic replicas. It checks for accidental uploads as well as visible deletions. The simulator check runs independently of desktop and doesn't use a Cloud account.

For workspace settings and Library changes, run `container_sync_test.py` on desktop and `testSyncDeletionAndRecovery` on the iOS simulator. They cover workspace default Flow and Canvas background changes, container appearance and bookmark metadata. Run `testBookmarkDetails` to exercise creating a subfolder and editing tags through the iOS Library.

### Other browser tests

For media playback and frame controls, install FFmpeg on the test machine and run `python tests/media_test.py`. For Mac packaging, register browser tests once in [mac_suite.py](../packaging/mac_suite.py). The archive and runner share that list. The [launcher](demo.py) picks the platform executable. Tests that need the Windows staging directory opt in with `demo.use_staged_runtime()`.

Run `python tests/tab_memory_test.py` for a 24-page sleep and wake check including the pinned-card preference. Run `python tests/sleep_playback_test.py` to check background playback and leave-page protection. See [performance diagnostics](../docs/performance.md#sleeping-tabs) for the paired and mixed-site memory runs.

Run `python tests/startup_perf.py` for three restarts with 240 web cards. See [startup and session restoration](../docs/performance.md#startup-and-session-restoration) for the other workspace sizes and restore policies.

Run `python tests/workspace_perf.py --cards 600` to exercise the flow switcher, group controls, card search and pointer drags. See [large workspace responsiveness](../docs/performance.md#large-workspace-responsiveness) for the timing definitions and dense layout test.

Run `python tests/idle_perf.py --settle 12 --seconds 30` to sample idle CPU before and after sleeping background cards. Use `--page` or `--float` to check animation throttling and restoration in a rolled-up Float. See [background CPU and wakeups](../docs/performance.md#background-cpu-and-wakeups).

Run `python tests/session_stability.py` to repeat sleep, wake, tab creation and closure, workspace switches and live Float transfers in a single disposable profile. See [long-running session stability](../docs/performance.md#long-running-session-stability) for stress settings and how to interpret memory and cleanup samples.

Run `python tests/sync_perf.py --automatic` to time note editing, committed workspace updates, history scans and two-profile folder Sync. See [Sync and storage performance](../docs/performance.md#sync-and-storage-performance) for dataset sizes, measurement boundaries and the separate race and corruption checks.

Run `python -B tests/cloud_perf.py ../kivo-cloud` to measure storage requests, delayed edits, retries, attachment recovery and large listings using a disposable loopback server. See [Cloud and network performance](../docs/performance.md#cloud-and-network-performance) for dependencies and scope.

Run `python tests/media_perf.py` with FFmpeg on the path to measure attachment imports, thumbnail generation, playback during note edits and cleanup. See [Media and attachment performance](../docs/performance.md#media-and-attachment-performance) for the fixture and memory measurements.

Run `python tests/extension_perf.py path/to/ublock.xpi` with a signed uBlock Origin package for a paired startup, idle and sleep/wake check. Add `--sync` to run the extension inventory and review regression separately. See [Extension performance](../docs/performance.md#extension-performance) for the workload and limits.

Use a fresh shell for desktop tests. `python tests/smoke.py` visits public sites and writes screenshots. See [performance diagnostics](../docs/performance.md) for desktop measurements.

## Choosing further tests

| Change | Relevant scripts |
| --- | --- |
| Library | `library_test.py`, `library_actions_test.py`, `library_navigation_test.py` |
| Sync and recovery | `sync_test.py`, `container_sync_test.py`, `scoped_library_test.py`, `sync_race_test.py`, `sync_stress_test.py`, `sync_trust_test.py`, `vault_backup_test.py` |
| Sync review | `sync_guided_test.py`, `sync_conflict_test.py`, `sync_workspace_removal_test.py`, `library_sync_test.py`, `sync_options_test.py`, `settings_sync_test.py` |
| Window startup and styles | `storage_test.py` (includes private windows), `card_groups_test.py`, `sidebar_activity_test.py`, `canvas_shortcuts_test.py` |
| Settings and onboarding | `onboarding_test.py`, `backup_dialog_test.py`, `new_tab_test.py`, `default_flow_test.py`, `startup_screen_test.py` |
| MCP | `mcp_test.py` and the [plugin reconnect instructions](../codex-marketplace/README.md) |

Check script arguments before running migration, cloud or update tests. Use disposable vaults and staged copies. The Mac packaging step flattens a subset of the tests beside the app so remote commands use the bare filenames.
