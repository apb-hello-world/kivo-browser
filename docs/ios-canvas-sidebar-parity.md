# Kivo Canvas and sidebar before iOS sync

Source review, 25 December 2026. Compared desktop Beta 1.3 (`d5a7593`) with the native iOS working tree including the Flow color changes. iOS paths below are relative to `kivo-ios/Native/App`. This is a feature and data review. No live vault was used.

**Card tree follow-up.** Desktop and iOS now reserve branches for parent-child relationships. A manual web-card connection adds a link count to both original rows. Open the count to visit a related page or remove the connection. Folding a branch leaves the count available. The count and the popup are derived from the graph and need no sync fields.

**Workspace follow-up.** A workspace owns its Flows, default destination, cards, notes, pins, groups and Canvas. Two workspaces can explicitly use the same browsing container. Each container has its own sign-ins, site data, browsing history, bookmarks and reading list. Desktop uses Firefox Places for No container, including existing records with unknown origins. Named containers use local Kivo records keyed by Firefox identity. Their bookmarks, collections and visits stay out of the existing sync adapter. Verify scoped searches, deletion and restarts with `tests/container_library_test.py`. Desktop downloads and saved Flows remain profile-wide. On iOS a container also owns its site settings and downloads. Private browsing has no workspace switcher or persistent store. App settings and extensions apply across regular workspaces.

**Container overrides.** Both platforms resolve the card’s explicit container first, then the Flow’s explicit container, then the workspace default. Keep explicit choices even when they match the current default. For example, a Personal workspace can have two cards for the same site, one following Personal and the other using Advertising. A change to the workspace default should reopen only the first card. Keep both cards in place and leave the old container’s data intact. Reopen a changed card at its current URL without restoring its previous navigation session. Test with `tests/container_test.py` on desktop and `testContainerManagement` and `testWorkspaces` on iOS.

Mobile stores a local-only flag in anticipation of sync. Keep that flag independent of the container choice. Include the workspace ID in every Flow lookup. Treat container IDs as device-local and require a mapping before opening a restored page. Neither a display name nor an unresolved numeric Firefox container ID is sufficient to select a local sign-in.

### Portable container identities

The shared default is `543de260-bf67-4595-adcd-1b7761ca6f47`. It maps to Firefox context zero and the standard iOS store. Desktop saves a one-to-one mapping in the profile preference `kivo.containerIdentities`. The iOS session stores a separate `syncID` alongside each existing WebKit store ID. Preserve that store ID when linking a device. Use lowercase UUID strings on the wire.

### Preview and first desktop import on iOS

In a regular workspace, open **Settings → Kivo Sync → Connect to server**. Enter the self-hosted HTTPS origin including any port. **Check server** verifies the public setup endpoint without account details. Enter the username and account password, then complete two-factor authentication if requested. If the account cannot unlock the vault automatically, use the separate sync passphrase or K43 recovery key.

**Remember this device** saves a server session and the vault key in separate device-only Keychain entries after a successful preview. **Kivo Sync** shows the saved username and server address on return, including after a restart. Tap that row and **Preview server workspaces** to check access and fetch a fresh snapshot. Back from the preview returns to the server account, then to Kivo Sync. Sign out removes saved access and requests revocation on the server. Without remembering, the client requests sign-out after reading. A sign-in can appear in server device and security activity. Previewing alone never imports anything.

**Merge from desktop** is available for an active server snapshot with portable container IDs. Select one workspace by name, counts and ID. **Add to this device** requires confirmation. It appends a workspace in the regular iOS session, leaves the current workspace selected and never publishes changes. **Undo merge** is available on the receipt until leaving that screen. Opening the workspace starts in All Flows. A second import of the same identity is disabled, including after relaunch. Identical names on separate workspaces receive a numeric suffix on iOS.

The import reuses matching container identities, creates missing containers with empty stores and shows any explicit mapping to an existing store before confirmation. The server keeps the original records. Mobile converts positions to centers, adapts unsupported sizes, reroutes lines and separates split panes. File cards, unsafe URLs, archived notes, navigation history, Library and recovery records are excluded. No subsequent edits or deletions are reconciled yet. Files previews remain read-only.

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
- Cards and notes support moving, resizing, locking, alignment guides, grid snapping, multi-selection, layout undo and redo, and zoom to fit. Groups support compact lists, expanded frames, colors, icons, and connections.
- Cards has Flow and group folding, drag and drop, pins and favorites. Notes has Markdown, commands, mentions, and backlinks. The Library has bookmarks, Read later, downloads, history, and notes.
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

## What must survive a round trip

Use a small, disposable desktop workspace and compare the decoded records before and after an iOS edit. Design for the following cases before letting a phone publish changes.

1. **Workspace identity and boundaries.** [Desktop storage](../src/platform/kivo-storage.js) and iOS `SessionStore.swift` both store multiple workspaces. Desktop [Unassigned](../src/browser/flows.js) normally has an ID of `loose-<workspace ID>` and a marker. iOS uses a reserved UUID. Map these per workspace. Preserve the difference between an Unassigned note and a Library-only note. Keep local-only spaces, private sessions, and local browsing state out of shared records.
2. **Geometry.** [Desktop](../src/canvas/live-cards.js) stores a canvas basis, automatic or explicit sizes, and top-left positions. Its snap grid is 32 units. iOS uses center offsets, a 22-point grid and a 2,048-point size ceiling in `CanvasLayout.swift`. Desktop widths can exceed that ceiling. Preserve original coordinates, group geometry, locks and bend points without snapping again on import. Opening a phone-sized view must not resize the desktop layout.
3. **Relationships and order.** Preserve page parent and related links, drawn note links, Markdown references, group endpoints, and bends separately. Preserve ordered membership and pane weights. iOS `CanvasGroups.swift` uses a member set and drops empty groups on restore. `CanvasNodes.swift` identifies connections by an unordered pair. Neither representation alone captures the desktop records.
4. **Visibility and continuity.** Map desktop hidden pin IDs to iOS `CardPin.onCanvas` with the correct polarity. Preserve pin order, favorites and group membership. [Desktop sync](../src/sync/kivo-sync.js) distinguishes a page's shared destination from device visits. Do not replace another device's page with a phone's latest URL or WebKit navigation data.
5. **Recovery and unsupported items.** Preserve file records and attachment references, aliases, container metadata, split panes, note versions, Trash, and [Card History](../src/browser/card-history.js). iOS currently deletes notes directly and keeps up to ten closed cards in memory. Do not open a container-bound page in a different identity without a choice. Leave unsupported records untouched and restrict edits that would invalidate them.
6. **Library.** [Library sync](../src/sync/LibrarySync.sys.mjs) has its own IDs and handles folders, collections, metadata and saved sets of pages. `Browser.swift` currently stores simple bookmark and Read later arrays. Keep Library writes disabled until metadata and duplicates survive the conversion.

## First acceptance test

Create two desktop workspaces, each with Unassigned. Include a pinned parent, a child in another Flow, a related page, a note with a Markdown reference, a custom bend, a collapsed group, a split card, an oversized card and a file. Mark one workspace local-only.

- A read-only import shows the correct tree and accents, with one original per card. A cross-Flow reference opens the original. Excluded content stays off the phone.
- Opening, zooming, folding a branch and relaunching leave the shared layout intact. A no-edit export produces no unintended record changes.
- Rename one card and move one note on iOS. Desktop receives just those intended changes. Existing links, geometry, unsupported items and recovery records survive.
- Edit the same note independently on both devices. Verify review and recovery before enabling two-way writes. Test against a disposable vault first.
