# Cross-Flow splits and the mobile Cards list

[Open the interactive prototype](cross-flow-splits.html). Everything runs locally with sample pages. Reset demo restores the example. The desktop mockup shows the original toolbar proposal. Beta 1.5 groups the toolbar controls under Flows, Page and Canvas.

## Desktop toolbar proposal

Keep navigation, address, pin, page actions, split and Page / Canvas beside the window controls. Leave an area to drag the window. Hide the sidebar with the first button. Home switches workspaces and the adjacent three dots open Float, pinned card management, Sync and Settings. The sidebar has one Flow filter, one general Add button and a shortcut on each Flow. Extensions, profile and the browser menu sit in the footer below notifications.

Try opening a single page, switching to Canvas, collapsing the sidebar, filtering Flows and opening the menu beside Home. Window controls and commands that would affect a real browser are illustrative.

## One view, two original cards

Ridge Trail lives in Explore → Weekend hikes. Peak weather lives in Planning → Conditions. Opening either brings up both pages and activates the one you chose. The address bar, Back, Find and other page actions follow the active pane. Each pane keeps its own history, sign-in container and Flow color.

1. Choose **Split with another card** from a web card. Search the current workspace by title, host, Flow or group. Show the partner’s full location and Flow color before selection. The prototype uses a short list.
2. Keep each sidebar row in its original position. Give each row a split icon in its own Flow color. A stronger outline identifies the active page. The indicator opens the list of partners and their locations. Avoid duplicate Related entries and extra connection lines.
3. Keep both original Canvas tiles, sizes, locks, connections and group memberships. Opening a tile, a compact group row or a sidebar row reaches the same view. A split alone never expands a group, reparents a page or moves another card.
4. On desktop, unfolded Duo and iPad, show the live panes with an adjustable divider where space permits. On narrow screens, show one page and a switcher with both titles. Preserve the divider ratio through folding and rotation.

### Lifecycle

| Action | Proposed result |
| --- | --- |
| Swap panes or drag divider | Change only the split order or proportions. Sidebar order stays intact. |
| Separate pages | Remove the view and leave both cards open. |
| Move a page inside the workspace | Move just that card. Keep its split and update its location label. |
| Move a page to another workspace | Explain that it will leave the split before the move. Never expose a page across workspaces. |
| Close one page | Close just that page through normal card closure. With one survivor, dissolve the split. Immediate Undo restores the pair if both pages are still eligible. |
| Open an unrelated card | Leave the pair available from either original row. A second pair can coexist. |
| Select a page already in another split | Offer a deliberate switch or separation before replacing an existing relationship. The prototype excludes those candidates. |

Keep existing single-tile splits working as they do today. Start with two ordinary web pages in different Flows or groups. Keep temporary previews, private sessions and unrelated workspaces out of the shared picker. Locked positions can stay locked because this action changes no geometry. Retain pin safeguards.

## Returning to Canvas

The iOS [page transition](../../kivo-ios/Native/App/Browser.swift) now saves the return point before clearing temporary group focus. The original intermittent jump has not been independently reproduced.

Capture a device-local return point when a page opens from Canvas. Include the workspace, view type, Flow or focused group, camera, original card ID and list scroll anchor. Switching panes must not replace it. Returning to Canvas should restore that view and identify the original row. If the user explicitly chooses another Flow, fits a group or switches workspaces, honor that new destination. If the group disappeared, reveal the original card if it survives. Otherwise fall back to the workspace camera. Keep this navigation state out of sync.

## Quick closing on mobile

Use **Cards** on a phone or folded Duo. Keep the existing sidebar on wide screens. Preserve **All Flows** as the Canvas framing control. The same Cards list should expose search, Flow filtering, the current workspace and its existing group structure. Default to **All cards**, with **Web only** for cleanup. Retain existing Library access, child rows and pinned controls in the real UI.

Swipe left to reveal **Close**. Keep the page name visible and require tapping Close. Keep the list open at the same position and offer Undo. The menu also supports closing without swiping. Use the existing closure, Trash and sync path. Keep the current pinned-page warning. Notes and files get no swipe deletion. Closing a split pane never closes the other page.

## Implementation and sync contract

Desktop [join](../src/browser/flows.js) moves pages into the destination Flow. The [desktop serializer](../src/platform/kivo-storage.js) and [iOS split model](../../kivo-ios/Native/App/SplitCards.swift) represent a split as one tile with shared geometry. Reusing that format for independent cards risks moving them on an older client.

The workspace record now carries an optional `splitViews` array. Each entry contains `id`, `name`, two ordered portable page IDs in `pages`, and two positive `weights` in the same order. The page records own the locations and containers. The active pane, zoom, scroll position and device layout stay local. Older desktop writers can omit this field on a workspace rewrite, so use matching development builds during testing. Pair changes share the workspace conflict policy.

### Test plan

1. Implement separate lookups for presentation partners and physical tile members. Keep bulk move, close and resize using physical membership. Read links only after resolving page ownership in the current workspace.
2. Add cross-platform fixtures before enabling writes. The current [desktop record builder](../src/sync/kivo-sync.js) and [mobile reader](../../kivo-ios/Native/App/VaultSnapshot.swift) handle different record sets. Check whether older writers preserve an unfamiliar relation through an unrelated edit and full sync. If they drop or delete it, require compatible writers before publishing relations. Never encode a substitute legacy split.
3. Treat a missing replica as pending, never as a close. Explicit separation deletes the relation alone. A confirmed page deletion or workspace transfer removes the affected reference. A stale replica cannot resurrect a closed page. For concurrent changes, merge unrelated page edits independently. Resolve competing partner assignments consistently on all clients without deleting pages.
4. Exercise two disposable desktop profiles and an isolated iOS replica. Verify original Flow IDs, group memberships, page order, independent coordinates, containers, links and colors through pairing, restart, unrelated edits, pane resize, close, undo, vault restore and an older client round trip.

The prototype demonstrates navigation, pairing, divider changes, separation and swipe-to-close with Undo. Its Canvas is a simplified group view. It does not simulate a live vault, WebKit sessions or camera restoration.
