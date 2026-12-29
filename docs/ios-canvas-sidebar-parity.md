# Kivo Canvas, sidebar and iOS sync parity

## Phase 8 · Development builds

Long-press a web card in the sidebar or on the Canvas and choose **Split card**. Choose another open web page in the same Flow and group. You can also select multiple pages on the Canvas. New splits require unlocked, unpinned pages with a URL. Temporary previews must be kept first.

A split is one Canvas tile. Each page keeps its own address, history and container. Wide layouts show live pages side by side when they fit. Drag a divider to adjust the widths. On compact screens, use the page strip to switch pages. **Edit split card** lets you rename the split, reorder pages, equalize widths or separate them. Closing one of two panes leaves the other as a regular web card.

**Card details** sets a web page's custom name and edits dimensions in desktop Canvas pixels. Select multiple cards for **Align left** or **Align top**. **Search group** matches page titles, addresses, split names and note text.

### Groups on iOS

Tap the group title or zoomed-out stack to read the list in focus. Use **Exit group focus** to return to your previous view. A long press on a list row opens that card’s Canvas menu. Expanding a stack with its chevron checks for nearby cards, other groups and Pinned. If there is no room, Kivo opens the expanded group in focus and leaves the shared stack compact.

### Next design decision for both platforms

[Try the cross-Flow split and phone Cards prototype](cross-flow-splits.html) or read the [interaction and sync design](cross-flow-splits.md).

Treat a split spanning Flows or groups as a shared view over existing pages. Keep each page’s original Canvas position, Flow color, sidebar row and container. Indicate the split on both sidebar rows and open the same view from either one. Before enabling this, define how older clients read the association and how closing or moving a page affects the view. Desktop currently moves the starting page into the chosen partner’s Flow. The iOS picker still limits partners to the same Flow and group.

### Cross-device check

Run [the encrypted desktop test](../tests/split_sync_test.py), then the iOS sync recovery check and `testSplitCard`. For a device check, use a disposable workspace. Create a named 1∶3 split on desktop, change an unrelated card on the phone, and verify the split stays intact. Reorder the pages, adjust the divider and rename one page on iOS. Check desktop after sync. Separate the pages, then check both devices after relaunch.

## After Phase 7 · Earlier assessment

The [sync guide](sync.md#what-travels-between-devices) lists the everyday data already shared through Kivo Cloud. This follow-up compares the Windows and iOS working trees. The earlier assessment below records the starting point, including several gaps already closed.

### Suggested next checks

1. **Split cards.** Desktop stores a split identifier, name, dimensions and pane weight on each [page](../src/platform/kivo-storage.js). On iOS, `WorkspaceImport.swift` opens each pane as a separate card. `MobilePublication.swift` can require review when a pane moves, resizes or closes. Test a two-pane split with unequal widths in a disposable vault. Change an unrelated note on the phone and verify the split survives intact on desktop. Then move the split and check that unrelated edits still sync. Decide the compact phone presentation separately.
2. **Custom web card names.** `VaultSnapshot.swift` reads the desktop alias as a title. `WebCard.swift` updates the title as pages load and `WorkspaceUpdate.swift` tracks no independent alias. Test renaming and clearing an alias on both devices, navigating, restarting and checking that the shared name stays independent of the page title.
3. **Recovery and device management.** Desktop offers [device approval and key management](../src/sync/kivo-sync.js), [account and device controls](../src/sync/cloud-devices.js) and [vault backups](../src/sync/vault-backups.js). iOS supports sign-in, two-factor challenges, recovery-key unlock and Files previews. Prioritize viewing and revoking devices, then backup and recovery drills. Keep any future MCP approval pairing separate from sync access.

For Canvas controls, compare [exact dimensions](../src/browser/card-tools.js), [edge alignment](../src/canvas/canvas-layout.js) and [group search](../src/canvas/card-groups.js) with the mobile menus. Mobile already has drag resizing and row and column arrangement. Float and Peek can wait.

## Original pre-sync assessment and follow-ups

Source review, 25 December 2026. Compared desktop Beta 1.3 (`d5a7593`) with the native iOS working tree including the Flow color changes. iOS paths below are relative to `kivo-ios/Native/App`. This is a feature and data review. No live vault was used.

**Card tree follow-up.** Desktop and iOS now reserve branches for parent-child relationships. A manual web-card connection adds a link count to both original rows. Open the count to visit a related page or remove the connection. Folding a branch leaves the count available. The count and the popup are derived from the graph and need no sync fields.

**Workspace follow-up.** A workspace owns its Flows, default destination, cards, notes, pins, groups and Canvas. Two workspaces can explicitly use the same browsing container. Each container has its own sign-ins, site data, browsing history, bookmarks and reading list. Desktop uses Firefox Places for No container, including existing records with unknown origins. Named containers use local Kivo records keyed by Firefox identity. Sync links these stores by portable container ID. Bookmark and history sync are independent device choices. Test encrypted transfers and deletions with `tests/scoped_library_test.py`. Verify scoped searches, deletion and restarts with `tests/container_library_test.py`. Desktop downloads and saved Flows remain profile-wide. On iOS a container also owns its site settings and downloads. Private browsing has no workspace switcher or persistent store. App settings and extensions apply across regular workspaces.

**Container overrides.** Both platforms resolve the card’s explicit container first, then the Flow’s explicit container, then the workspace default. Keep explicit choices even when they match the current default. For example, a Personal workspace can have two cards for the same site, one following Personal and the other using Advertising. A change to the workspace default should reopen only the first card. Keep both cards in place and leave the old container’s data intact. Reopen a changed card at its current URL without restoring its previous navigation session. Test with `tests/container_test.py` on desktop and `testContainerManagement` and `testWorkspaces` on iOS.

Mobile stores a local-only flag in anticipation of sync. Keep that flag independent of the container choice. Include the workspace ID in every Flow lookup. Treat container IDs as device-local and require a mapping before opening a restored page. Neither a display name nor an unresolved numeric Firefox container ID is sufficient to select a local sign-in.

### Portable container identities

The shared default is `543de260-bf67-4595-adcd-1b7761ca6f47`. It maps to Firefox context zero and the standard iOS store. Desktop saves a one-to-one mapping in the profile preference `kivo.containerIdentities`. The iOS session stores a separate `syncID` alongside each existing WebKit store ID. Preserve that store ID when linking a device. Use lowercase UUID strings on the wire.

### Preview and first desktop import on iOS

In a regular workspace, open **Settings → Kivo Sync → Connect to server**. Enter the self-hosted HTTPS origin including any port. **Check server** verifies the public setup endpoint without account details. Enter the username and account password, then complete two-factor authentication if requested. If the account cannot unlock the vault automatically, use the separate sync passphrase or K43 recovery key.

**Remember this device** saves a server session and the vault key in separate device-only Keychain entries after a successful preview. **Kivo Sync** shows the saved username and server address on return, including after a restart. Tap that row and **Preview server workspaces** to check access and fetch a fresh snapshot. Back from the preview returns to the server account, then to Kivo Sync. Sign out removes saved access and requests revocation on the server. Without remembering, the client requests sign-out after reading. A sign-in can appear in server device and security activity. Previewing alone never imports anything.

**Merge from desktop** is available for an active server snapshot with portable container IDs. Select one workspace by name, counts and ID. **Add to this device** requires confirmation. It appends a workspace in the regular iOS session, leaves the current workspace selected and never publishes changes. **Undo merge** is available on the receipt until leaving that screen. Opening the workspace starts in All Flows. A second import of the same identity is disabled, including after relaunch. Identical names on separate workspaces receive a numeric suffix on iOS.

The import reuses matching container identities, creates missing containers with empty stores and shows any explicit mapping to an existing store before confirmation. The server keeps the original records. Mobile converts positions to centers, adapts unsupported sizes, reroutes lines and separates split panes. File contents, unsafe URLs, archived notes, navigation history, Library and recovery records are excluded. No subsequent edits or deletions are reconciled yet. Files previews remain read-only.

For an offline preview select the entire sync folder in Files or a downloaded `.kivovault` file from **Sync vault backups**. Use the passphrase or K43 recovery key for that copy. A directory of backups and portable `.kivo` exports are different formats. The preview lists each profile separately and opens the latest active snapshot. Tentative container links are scoped to the current preview.

The mobile preview reads up to 128 profiles, 64 MiB per encrypted replica and 128 MiB of replica data in total. It verifies the KVB1 index and selected metadata, skips attachment payloads and never opens a page. It does not replace desktop backup verification. Use **Compare workspaces** to inspect the selected profile beside this device.

The comparison skips private and local-only workspaces. It matches by ID within a workspace and treats the built-in Unassigned Flow as a workspace-scoped destination. Identical names do not join independently created items. To inspect two separate workspaces, choose them in the detail view. The two lists then follow their own Flow order.

For matching IDs, **Differences only** filters the report. Note text and addresses are compared using in-memory fingerprints. A desktop home address and a current mobile address can legitimately differ. A deletion marker that matches an existing device item needs review. Absence alone is insufficient evidence of deletion. This report does not compare Canvas geometry, connector routing, attachment bytes or navigation history, and it never applies changes.

The first shared named container upgrades a desktop replica to version 2. Default-only vaults can stay on version 1. Each `container/<uuid>` row contains `id`, `name`, `icon` and `color`. The catalog starts with containers referenced by shared records, including Card History. Previously shared entries remain available for recovery. Never enumerate unused or exclusively local containers into a new vault.

| Record | Portable assignment |
| --- | --- |
| Workspace | Required `containerId`, including the default |
| Flow | Omit `containerId` to inherit from the workspace |
| Web card | Omit `containerId` to inherit. An explicit choice has both `containerOverride: true` and `containerId`, even when it matches the parent |
| Card History | Translate nested assignments and closed pages before publishing and again before restoration |

Upgrade from the original desktop with **Sync now**. Review its account assignments before accepting. Other profiles must be running a compatible build before reading the new replica. A legacy numeric reference from a different profile blocks sync until a reviewed revision covers it. On another device, create a separate store by default. Linking an existing local account requires an explicit selection. An existing local name can differ from the catalog label. Keep addresses and assignments separate when reconstructing a card. Never transfer session cookies, sign-ins or navigation stacks.

Run `tests/container_sync_test.py` with two disposable profiles. To exercise migration on Windows set `KIVO_LEGACY_STAGE` to the directory of a compatible pre-v2 Kivo package containing `runtime/Kivo.exe`. The script creates its own encrypted vault. Run `node tests/container_policy_test.mjs` for malformed mappings, nested restore points, inheritance and explicit default tests. The iOS simulator check is `Checks/WorkspaceMigration.py`.

## What already carries over

- The freeform Canvas shows multiple Flows together. Choosing a Flow frames its contents. Groups enclose cards. Flows supply accents. Pinned has its own shortcuts.
- In the iOS Cards sidebar, the Flow name and chevron both toggle its contents. Use the Flow picker or long-press and choose **Fit Flow on Canvas** to change the view. The layout button shows the current zoom during a pinch.
- After importing or refreshing a shared workspace, new iOS web cards and **Reset size** use the desktop workspace dimensions. Existing sizes survive a refresh. Note cards and independent mobile workspaces keep their original defaults.
- Cards and notes support moving, resizing, locking, alignment guides, grid snapping, multi-selection, layout undo and redo, and zoom to fit. Groups support compact lists, expanded frames, colors, icons, and connections.
- Cards has Flow and group folding, drag and drop, pins and favorites. Notes has Markdown, commands, mentions, and backlinks. The Library lists Bookmarks, Read later, Received (when connected), Downloads, Media, History, Saved flows, Routing, Notes, Files, Collections and Trash. Saved flows and external link rules use the Library sync setting.
- Notes, Files, Media and Trash default to All Workspaces. Pick a workspace to filter results. Media shows image, audio and video file cards without fetching their contents. Collections are grouped by container and appear when they contain bookmarks. Private sessions stay separate.
- Keep tap-to-open page previews, touch targets, Pencil input, and compact note reading. Desktop live pages and hover controls are poor tests of whether a mobile workspace can be saved correctly.

## Where the actions differ

| Area | Desktop behavior still missing or partial on iOS | Suggested order |
| --- | --- | --- |
| [Card relationships](../src/canvas/connections.js) | Both platforms distinguish branches, cross-Flow references, pinned origins and manual connections. Preserve these distinctions when mapping split cards to page IDs. | Before sync |
| [Opening links](../src/browser/flows.js) | Desktop can remember the opener of a new page. Offer jump to parent, change parent, detach, select and fit branch, and arrange branch. Keep manually related cards out of the child tree. | First |
| [Cards sidebar](../src/browser/navigation.js) | iOS now supports filtering by Flow independently of Canvas focus, following the active card, folding all Flows, folding Pinned and adding cards from a Flow heading. Check the filter and fold state after switching workspaces. | Regression |
| [Card and Flow menus](../src/browser/card-menu.js) | Each workspace now has its own default Flow. Remaining work includes web card title overrides, [exact page dimensions](../src/browser/card-tools.js) and sidebar shortcuts for duplicate and connected note. | With the tree |
| [Notes](../src/canvas/notes.js) and [files](../src/canvas/files.js) | Derive reference lines from Markdown, browse links from the sidebar, restore deleted notes, compare revisions, duplicate notes, and place files or media as cards. Downloading a file on iOS does not create a Canvas item. | Protect the records before writing |
| [Groups](../src/canvas/card-groups.js) and [selection](../src/canvas/canvas-layout.js) | Group search, isolated focus when expansion would overlap neighbors, tidy to grid, new note inside a group, collapse everywhere, align left or top, and bulk pin. Mobile row and column arrangement serve a different purpose from edge alignment. | Follow-up |
| [Split cards](../src/browser/flows.js) | Multiple web pages in one card with a pane order and size weights. This is separate from an organizational group. | Preserve first, decide the compact UI later |
| [Library](../src/library/library.js) | Bookmark folders, collections, tags, notes, read state, Saved Flows, Files, Media, Trash, Routing, and Received. Desktop sync covers only some of these. | Before enabling the corresponding category |
| [Flows view](../src/settings/fly-settings.js) | Desktop has a separate Rows, Grid, or Compact overview. The iOS Flow picker and All Flows camera do not provide that overview. Keep it distinct from freeform Canvas. | Later |
| [Device controls](../src/browser/navigation.js) | Sidebar edge and visibility preferences, sleep and wake controls, site sleep exceptions, Float, Peek, and desktop keyboard or mouse shortcuts. | Later, where useful on the device |

## File cards on mobile

Desktop and Kivo Dev share the same note record with attachment metadata and an encrypted asset reference. Kivo Cloud enforces a 128 MiB plaintext limit per file plus 28 bytes of encryption overhead. The account quota applies separately.

Mobile sync reads the card metadata, group, placement and connections. Opening a file in a connected workspace downloads its contents to temporary storage after authentication, size and digest checks. Uploads from Files verify the encrypted object before publishing the card. See [file cards in Kivo Dev](sync.md#file-cards-in-kivo-dev).

Run `node Checks/FileCardServer.cjs <simulator-uuid>` in the native iOS project with the Debug build installed to test against a disposable loopback server. Pass 134217728 as the second argument for the boundary case. Desktop tests use `tests/sync_test.py` and `tests/cloud_perf.py`.

## What must survive a round trip

Use a small, disposable desktop workspace and compare the decoded records before and after an iOS edit. Design for the following cases before letting a phone publish changes.

1. **Workspace identity and boundaries.** [Desktop storage](../src/platform/kivo-storage.js) and iOS `SessionStore.swift` both store multiple workspaces. Desktop [Unassigned](../src/browser/flows.js) normally has an ID of `loose-<workspace ID>` and a marker. iOS uses a reserved UUID. Map these per workspace. Preserve the difference between an Unassigned note and a Library-only note. Keep local-only spaces, private sessions, and local browsing state out of shared records.
2. **Geometry.** [Desktop](../src/canvas/live-cards.js) stores a canvas basis, automatic or explicit sizes, and top-left positions. Its snap grid is 32 units. iOS uses center offsets, a 22-point grid and a 2,048-point size ceiling in `CanvasLayout.swift`. Desktop widths can exceed that ceiling. Preserve original coordinates, group geometry, locks and bend points without snapping again on import. Opening a phone-sized view must not resize the desktop layout.
3. **Relationships and order.** Preserve page parent and related links, drawn note links, Markdown references, group endpoints, and bends separately. Preserve ordered membership and pane weights. iOS `CanvasGroups.swift` uses a member set and drops empty groups on restore. `CanvasNodes.swift` identifies connections by an unordered pair. Neither representation alone captures the desktop records.
4. **Visibility and continuity.** Map desktop hidden pin IDs to iOS `CardPin.onCanvas` with the correct polarity. Preserve pin order, favorites and group membership. [Desktop sync](../src/sync/kivo-sync.js) distinguishes a page's shared destination from device visits. Do not replace another device's page with a phone's latest URL or WebKit navigation data.
5. **Recovery and unsupported items.** Preserve file records and attachment references, aliases, container metadata, split panes, note versions, Trash, and [Card History](../src/browser/card-history.js). Kivo Dev syncs note revisions, shared closed pages and note and file Trash. Library → Trash includes closed pages and activity. The Card History shortcut opens the same page. Organizational events are read-only on mobile. The local reopen stack remains independent. Do not open a container-bound page in a different identity without a choice. Leave unsupported records untouched and restrict edits that would invalidate them.
6. **Library.** [Library sync](../src/sync/LibrarySync.sys.mjs) has its own IDs and handles folders, collections, metadata and saved sets of pages. `Browser.swift` currently stores simple bookmark and Read later arrays. Keep Library writes disabled until metadata and duplicates survive the conversion.

## First acceptance test

Create two desktop workspaces, each with Unassigned. Include a pinned parent, a child in another Flow, a related page, a note with a Markdown reference, a custom bend, a collapsed group, a split card, an oversized card and a file. Mark one workspace local-only.

- A read-only import shows the correct tree and accents, with one original per card. A cross-Flow reference opens the original. Excluded content stays off the phone.
- Opening, zooming, folding a branch and relaunching leave the shared layout intact. A no-edit export produces no unintended record changes.
- Rename one card and move one note on iOS. Desktop receives just those intended changes. Existing links, geometry, unsupported items and recovery records survive.
- Edit the same note independently on both devices. Verify review and recovery before enabling two-way writes. Test against a disposable vault first.
