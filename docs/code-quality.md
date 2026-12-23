# Beta 1 code quality review

**Baseline — Preview 53.3, browser repository.** This review covers contributor setup, browser script organization, selected recurring UI problems and packaging. It does not certify the browser for release. Performance, security, the Cloud server and the website need separate reviews.

## How to trace a change

1. [build.ps1](../build.ps1) copies browser assets and inserts hooks into the pinned Gecko checkout. [mac_input.py](../packaging/mac_input.py) collects those changes for the Mac build. Edit the overlay in this repository.
2. [fly-mode.js](../src/browser/fly-mode.js) loads scripts in order into the browser window. [flows.js](../src/browser/flows.js) supplies the shared `window.CardFlows` object. Modules often call it `m` or `model`. Follow both the registration and the first call when changing a method.
3. [canvas-layout.js](../src/canvas/canvas-layout.js) owns selection and layout commands. [live-cards.js](../src/canvas/live-cards.js) projects browser panels and routes input. [notes.js](../src/canvas/notes.js) positions notes and files, while [files.js](../src/canvas/files.js) owns media content. [card-groups.js](../src/canvas/card-groups.js) controls group membership and frames.
4. [KivoStore.sys.mjs](../src/platform/KivoStore.sys.mjs) persists workspace data and note versions. [kivo-sync.js](../src/sync/kivo-sync.js) coordinates replicas, review and publishing. A revision in history does not by itself change the current note.

## Findings and next changes

Priority describes the risk of future changes. These are maintenance findings, not reports of reproduced data loss.

### 1. Make Sync decisions explicit

[kivo-sync.js](../src/sync/kivo-sync.js) coordinates a pass. Start with `pass(session, options)` and follow the named actions. A normal manual pass takes just the session.

| Option | When it is used |
| --- | --- |
| `reviewConnection` | Ask the joining profile to review the proposed workspace before taking a snapshot. |
| `automatic` | Allow background checks to reuse verified replicas while the cache is valid. |
| `resolution` | Apply a decision to the reviewed drafts. Changed drafts must be reviewed again. |
| `libraryApproval` | Enable Library sync. Reuse the decision on a bounded retry only if both reviewed inputs still match. |

- [x] Separate replica reading, cache selection and publication. Keep the local checkpoint before upload. Recheck the folder and the previous replica tag before replacing an existing replica.
- [x] Move deterministic conflict handling to [SyncMerge.sys.mjs](../src/sync/SyncMerge.sys.mjs). The caller handles interactive decisions and creating duplicate pages or bookmarks. The [merge test](../tests/sync_merge_test.cjs) imports the production module and reports the seed and arrival order on failure.
- [x] Share [NoteHistory.sys.mjs](../src/sync/NoteHistory.sys.mjs) between the store and Sync. Local retention counts characters. The outgoing budget counts encoded JSON bytes and gives each eligible note a turn before sending older versions. [Policy tests](../tests/sync_policy_test.mjs) cover missing history, equal timestamps, duplicates, excluded notes and byte limits.
- [x] Move the comparison and join dialogs into [sync-review.js](../src/sync/sync-review.js). Read current state when applying a choice. [Conflict tests](../tests/sync_conflict_test.py) change a draft during review, then pause the other writer between decisions. [Race tests](../tests/sync_race_test.py) exercise simultaneous publication and recovery after a checkpoint.
- [x] Exercise two independent profiles, concurrent edits, an interruption after checkpointing, guided review, Library opt-in, trust and recovery with disposable vaults.

Preserve the distinction between the current note and its revisions. The store checks eligibility again after applying the workspace because a newly received note might not exist locally during planning. Keep file writes on the store queue.

### 2. Test the same input in both windows

The main canvas and [Float](../src/canvas/float.js) share the following decisions in [live-cards.js](../src/canvas/live-cards.js).

| Decision | Shared code | Window responsibility |
| --- | --- | --- |
| What to show | `webPanels.noteMode` and `liveAt` | Paint the summary, excerpt or readable note. Manage live page ownership. |
| Who handles a wheel event | `canvasInput.wheelIntent` | Identify the target, preserve active scroll sequences and apply window shortcuts. |
| How far to move | `wheelDelta`, `step` and `zoomAt` | Store the camera, gesture timers, alignment and focus independently. |

Read `deltaMode` before reading wheel deltas. A window listener that consumes an event must be non-passive. A regression test caught Float moving its camera while the event still allowed native scrolling. Check cancellation **and** the resulting view. A readable note accepts ordinary scrolling. Alt-wheel over that same note controls the canvas.

- [x] Test transitions around 20% for excerpts, 35% for live pages and 48% for readable notes in [main](../tests/canvas_previews_test.py) and [Float](../tests/float_workspace_test.py). [Canvas shortcuts](../tests/canvas_shortcuts_test.py) also drags the same note body at 42% and 55%.
- [x] Share wheel classification while keeping camera state, focus, live tab ownership and event listeners separate.
- [x] Check all four painted media edges at six zoom levels. The test uses a contrasting accent and checks screenshot pixels.

[CanvasGeometry.sys.mjs](../src/canvas/CanvasGeometry.sys.mjs) calculates viewport limits, safe panning distances, split boundaries, Float insets and media controls. The [geometry tests](../tests/canvas_geometry_test.mjs) use the same functions without a browser. Three details matter when changing them.

- Main positions panels in world coordinates. During a pan, tracking the nearest omitted cards avoids a full layout until the visible set can change.
- Float rounds the scene translation and tile origin separately. Rounding their sum instead can shift a live panel by one screen pixel.
- Media controls depend on the visible width and height after insets and the header. File borders paint above their contents. A resize handle follows the inner corner after subtracting stroke and offset.

- [x] Compare framed and frameless corners, selected and unselected, in [files_test.py](../tests/files_test.py). The test checks computed radii separately from painted edges. [media_test.py](../tests/media_test.py) uses FFmpeg for playback and frame toggling.

### 3. Remove UI conventions that are easy to mix up

- [x] [fly-mode.js](../src/browser/fly-mode.js) now uses the [workspace helper](../src/browser/workspaces.js) with the argument order `el(parent, tag, text, className)`. Previously the two string arguments were reversed in the sidebar. Keep helpers that create elements in a different window bound to that document.
- [x] Backup counts, snapshot selection, Trash retention and Sync providers use [dialogField](../src/settings/card-settings.js). Apply spacing to the row and link the label with `htmlFor`. Use `setDialogSelection` when restoring a selection from saved state. Assigning a value in code does not fire a change event, so the width hint can otherwise describe the previous option.
- [x] [Backup dialog tests](../tests/backup_dialog_test.py) check linked controls, focus, search, row overflow and cancellation. [Sync options](../tests/sync_options_test.py) checks provider spacing and a two-profile preference round trip. The [default flow test](../tests/default_flow_test.py) checks the same field component with a long workspace name in a narrow window.
- [x] Leave arrow keys with native number and selection fields. Check Tab traversal, cancellation and search in Settings. [Canvas shortcuts](../tests/canvas_shortcuts_test.py) checks the flow picker opens, closes and opens again on repeated clicks. Native light dismissal can fire before the click handler.
- [ ] Extend narrow-window and keyboard testing to custom controls outside these paths. Keep multi-step prompts in one `dialogSteps` session to avoid recreating the backdrop.

### 4. Improve readability in reviewable pieces

- [x] Separate board projection from live panel updates. [live-cards.js](../src/canvas/live-cards.js) owns the camera and mounted panels. [notes.js](../src/canvas/notes.js) applies media controls to the existing node so playback survives redraws.
- [x] Move the group, quick access and flow picker rules into [card-groups.css](../src/canvas/card-groups.css). Load it immediately after [fly-mode.css](../src/browser/fly-mode.css) to preserve the cascade. The startup script lists styles and scripts in execution order, including the private-window and Windows-only branches.
- [x] Isolate Page and Canvas control placement in `updateViewSwitch` in [live-cards.js](../src/canvas/live-cards.js). Check note headers, split panes and returning to the previous view after resizing.
- [ ] Further cleanup can separate row navigation from panel updates in `layout` and account settings from Sync coordination. Keep behavior tests beside each extraction and avoid reformatting unrelated files or vendored code.

## Contributor checks

- Both packagers use [browser_defaults.py](../packaging/browser_defaults.py). The Mac packager no longer searches the Windows staging script for a dictionary. The generated Mac preferences, hooks and browser assets matched the baseline byte for byte.
- [mac_suite.py](../packaging/mac_suite.py) supplies both the test archive and execution order. The shared launcher chooses the platform executable. The trust test runs as a normal script. The suite now includes the rendered file-edge regression.
- [check_source.py](../packaging/check_source.py) checks browser script syntax, asset paths, Mac inputs, local guide links and release tag consistency without a Gecko checkout. The [test guide](../tests/README.md) lists the commands. These checks do not validate Gecko behavior or replace native tests.
