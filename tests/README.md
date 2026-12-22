# Testing Kivo

For Cloud account changes, install the dependencies from the sibling Cloud Dockerfile in your test environment and build the local browser runtime. Run `python tests/cloud_accounts_test.py ../kivo-cloud` for the password-only and administration workflows. Add `--factors` to exercise QR enrollment, code reuse rejection, password reset, authenticator sign-in, recovery code replacement and disabling two-factor authentication. Both modes use temporary profiles and a loopback server.

Run these commands from the repository root. The Python browser tests are individual scripts. Some launch windows, require specific fixtures or exercise installers. Choose the scripts relevant to the change.

## Checks without a browser build

```sh
node tests/release_test.mjs
node tests/sync_merge_test.cjs
python -m compileall -q packaging tests
```

The Node checks exercise release selection and sync merge ordering. Compilation checks Python syntax. The [CI workflow](../.github/workflows/release-checks.yml) also verifies release plans without publishing.

## Browser checks

Build the [Windows artifact](../docs/build.md) first. The shared [launcher](demo.py) locates the executable and [storage harness](storage_test.py) connects to a test browser. These examples use disposable profiles.

```powershell
$env:MOZ_HEADLESS = '1'
python tests/canvas_navigation_test.py
python tests/canvas_selection_test.py
python tests/canvas_item_test.py
python tests/float_workspace_test.py
python tests/float_handoff_test.py
python tests/sidebar_grid_test.py
```

Use a fresh shell for desktop tests. `python tests/smoke.py` visits public sites and writes screenshots. See [performance diagnostics](../docs/performance.md) for desktop measurements.

## Choosing further tests

| Change | Relevant scripts |
| --- | --- |
| Library | `library_test.py`, `library_actions_test.py`, `library_navigation_test.py` |
| Sync | `sync_race_test.py`, `sync_stress_test.py`, `sync_trust_test.py`, `library_sync_test.py` |
| Settings and onboarding | `new_tab_test.py`, `default_flow_test.py`, `startup_screen_test.py` |
| MCP | `mcp_test.py` and the [plugin reconnect instructions](../codex-marketplace/README.md) |

Check script arguments before running migration, cloud or update tests. Use disposable vaults and staged copies. The Mac packaging step flattens a subset of the tests beside the app so remote commands use the bare filenames.
