# Contributing to Kivo

Start with the [build guide](docs/build.md) and [test guide](tests/README.md). Run commands from the repository root. Keep each change focused and include the steps to reproduce the issue, the platforms checked and a regression test where practical.

## First check

With Python 3.11+ and Node.js on your path, run the same source checks as CI from the repository root.

```sh
python packaging/check_source.py --tests
```

This works without a Firefox checkout or an npm install. Use the [browser tests](tests/README.md#browser-checks) for changes to window behavior.

## Beta 1 feature freeze

Preview 53.3 is the feature baseline. Until Beta 1, prioritize bug fixes, accessibility, reliability, performance, security, tests, documentation and focused cleanup. Keep new features for the next development cycle. Describe the behavior a refactor preserves and how you checked it.

The [code quality review](docs/code-quality.md) traces the main code paths and lists open work. Follow [.editorconfig](.editorconfig) in new code. Keep unrelated formatting out of functional patches.

## Finding the code

| Area | Starting points |
| --- | --- |
| [Browser](src/browser/) | `fly-mode.js` and `fly-mode.css` for the main window, `flows.js` and `workspaces.js` for organization |
| [Canvas and Float](src/canvas/) | `canvas-layout.js` for selection, `card-groups.js` for group frames, `notes.js` and `files.js` for note and media cards, `live-cards.js` for web cards, `float.js` for the companion window and the CardInput actors for events |
| [Library](src/library/) | `library.js` for the UI and `LibraryStore.sys.mjs` for persistence |
| [Settings](src/settings/) | Preferences, search, onboarding and diagnostics |
| [Sync](src/sync/) | `kivo-sync.js` for coordination, `sync-review.js` for decisions shown to users, `SyncMerge.sys.mjs` for merge rules and `NoteHistory.sys.mjs` for version retention |
| [Agent access](src/mcp/) | MCP permissions, site access and page tools. The native bridge is in [packaging](packaging/KivoMCP.cs) |
| [Platform](src/platform/) | Startup, profile storage, hotkeys, extension recovery and updates |

## Making a change

Edit the source here. Changes made only inside the local Firefox checkout will be lost on a clean build. Keep Gecko integration changes in [build.ps1](build.ps1) so reviewers can inspect each hook.

Place browser assets one directory below `src/` and give each file a unique basename. Gecko loads them in a single flat namespace. Register new files in the copy and packaging steps in `build.ps1` and include them in Git before creating the [Mac archive](packaging/mac_input.py). Run `python packaging/check_source.py` before building. Keep runtime URLs independent of source folders.

Use SVGs for controls and give icon-only buttons accessible names. Reuse `kivo-chevron.svg` for disclosures. Settings action rows already supply a trailing chevron. Check narrow windows and both desktop platforms when changing shared UI.

For multi-step settings dialogs, use `m.dialogSteps` in [card-settings.js](src/settings/card-settings.js). Render each step with `steps.page()`, wait for input with `steps.wait()` and advance with `steps.next()`. Pass the same steps to password prompts and confirmations. Keep the modal open through network requests so the underlying settings screen never flashes between steps. Test the same dialog stays open through the full sequence, including Back and Cancel.

## Keeping reviews reproducible

Use disposable profiles and synthetic data. Keep credentials, recovery keys, browsing history, private URLs, signing material and generated artifacts out of commits and bug reports. Check the staged diff before sharing. The root ignore rules deliberately limit what can enter Git.

Treat [historical notes](docs/history/) as snapshots of past behavior and test scenarios. Update the current guides when commands change. Keep preview announcements out of the README.
