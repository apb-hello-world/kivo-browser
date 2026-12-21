# Kivo

Kivo is a Firefox-based browser that gives your pages a place on a canvas. Arrange live pages side by side, organize them into flows and workspaces, and zoom out to Flows to see where everything is.

The companion [Kivo Cloud](https://github.com/apb-hello-world/kivo-cloud) repository is reserved for the planned self-hostable sync service. Local folder sync works independently.

## Windows preview

[Preview 40](PREVIEW-40.md) adds Kivo Float for quick searches and links above other windows.

[Preview 39](PREVIEW-39.md) adds Send to device, a Received inbox, device controls and automatic sync after changes.

[Preview 38](PREVIEW-38.md) remembers pin positions and brings context menus to flows, Library sections and collections.

[Preview 37](PREVIEW-37.md) adds opt-in Library sync through the encrypted folder, duplicate review, bookmark conflict handling and Library recovery from snapshots and encrypted backups.

[Preview 36](PREVIEW-36.md) adds the Hybrid Library. Save bookmarks to multiple collections, drag them onto the canvas, restore saved flows and route external links.

[Preview 35](PREVIEW-35.md) adds portable Kivo preferences, cached website icons and reviewed extension installs. [Preview 34](PREVIEW-34.md) introduced independent browsing on each device and **Continue from** for pinned and regular cards.

Run **dist/KivoSetup.exe** on x64 Windows to install Kivo for the current user. Launch **Kivo** from Start or run `%LOCALAPPDATA%\Programs\Kivo\Kivo.exe`. Keep the runtime directory with the launcher. The installed browser stores its own profiles under `%APPDATA%\Kivo`. It starts fresh, without importing Firefox, Zen or the development profile.

To handle web links, open **Settings → Apps → Default apps → Kivo → Set default**. The installer registers HTTP, HTTPS, .htm and .html and leaves the choice to you. To remove the preview, close Kivo and use **Settings → Apps → Installed apps → Kivo → Uninstall**. This preserves the Kivo profile.

Local builds default to unsigned Windows executables. Use signed installers for GitHub releases. See [cross-platform releases](PREVIEW-RELEASES.md) and [staged Windows updates](PREVIEW-40-UPDATES.md) for local testing and GitHub release requirements. Kivo does not receive upstream Firefox security updates automatically.

### Install scope and migration

The standard installer targets the current Windows user. After building Firefox, run `./packaging/build.ps1 -Machine` to build `dist/KivoSetup-AllUsers.exe`. This installer requires elevation, registers Kivo for all users and installs in Program Files. Profiles remain per user. The machine installer does not start the browser.

For an existing per-user installation, run `./packaging/compile.cmd profile-id` and `python packaging/machine_profile.py` from the project root as the original user to check the current mapping. Close Kivo, back up the Kivo profile directory and install the all-users build without opening it. Run `python packaging/machine_profile.py --apply` as the original user before first launch. This adds an installation mapping to the same profile and saves the original indexes under `%APPDATA%\Kivo\BeforeMachineInstall`. It refuses to replace a preexisting machine mapping. Use `--rollback` with Kivo closed to revert unchanged indexes. It cannot undo changes to profile contents.

Launch the Program Files copy explicitly and check your workspaces and extensions. Only after checking, remove the old per-user installation with its own uninstaller to clear the overriding user registrations. Recheck default apps and recreate any pinned shortcuts pointing to the old path.

### Windows release signing

Use `./packaging/build.ps1 -Machine -StageUpdate` for routine local testing after bootstrap and `./packaging/build.ps1 -Machine -Sign` for an all-users release. Publish the verified `dist/KivoSetup-AllUsers-Signed.exe` and its matching `.exe.manifest` from the same successful run. Packaging does not upload anything.

Signed builds check the runtime against `packaging/signing-inputs.json` before branding. On Firefox updates, review the executable and DLL inventory against the corresponding Mozilla artifacts before updating the SHA-256 hashes. The entry for `Kivo.exe` uses the original `firefox.exe` hash. For Preview 32 the other binaries come from the Firefox target ZIP, except `bin/minidumpwriter.exe` from the common tests archive. Preserve valid vendor signatures. Unsigned helpers and libraries are signed only in staging, leaving the development runtime untouched.

Add `-Sign` to either packaging command after configuring Azure Artifact Signing. Use Windows SDK 10.0.26100.0 x64 and .NET 10. Extract the verified Microsoft.ArtifactSigning.Client 1.0.151 NuGet package to `dist/sign-1.0.151` and NSIS 3.13 to `dist/nsis-3.13`. The NSIS version bundled with MozillaBuild lacks the uninstaller signing hook.

Set `ATD_SIGN_METADATA` to an absolute path outside the checkout containing Microsoft's signing metadata JSON with the region endpoint, account name and certificate profile. Use a verified Public Trust profile, grant the signing principal the certificate profile signer role and authenticate with Azure CLI. See [Microsoft's signing integration instructions](https://learn.microsoft.com/en-us/azure/artifact-signing/how-to-signing-integrations) for credential exclusions. Keep credentials outside the metadata. Run `./packaging/sign.ps1 -Check` to validate local tools and configuration without requesting a signature. This does not check Azure permissions. Signed builds verify the runtime, launcher, embedded uninstaller and final installer, and produce a separate `-Signed.exe` output.

### Import a development session

After opening installed Kivo once, close it and the development build normally. From the project root, run `python packaging/migrate.py` with Python 3.12 or later. This one-time Windows import creates **Kivo Development Import** from `flows-profile` and selects it on the next launch. It leaves both earlier profiles intact. It requires one registered Kivo installation and a clean saved development session.

The import includes SessionStore data, Kivo settings, containers, bookmarks and history, extensions and their local settings. It skips the general site storage, cookies and saved-password databases. Restored tabs and extensions may retain sensitive session data. Some sites and extensions may require signing in again.

To return to the previous profile, close Kivo and run `python packaging/migrate.py --rollback`. This restores the backed-up profile indexes from `%APPDATA%\Kivo\DevelopmentImport` only if the indexes are unchanged since import. Otherwise use `about:profiles` to choose the previous profile. The imported files remain on disk.

### First Flight

New Kivo profiles open a six-step tour. Use **Kivo settings → General → Replay Kivo onboarding** to return to it. **Back** from the final step preserves your completed card move. **Skip lesson** advances past an exercise. Escape closes an open menu or search first. On the last step it focuses **Open Kivo** before exiting.

**Apply colors** saves the default accent and canvas background. Existing workspace and flow overrides still take priority. Browser import opens Firefox’s import wizard and lets you choose what to bring over. It is separate from the development session migration above. The final step can open Windows Default apps. Windows leaves the choice to you.

On step 4, hold Alt and drag to pan. Alt+scroll up over a card to 100%, then scroll up once to align and again to fit the window. Scroll down to restore the card, zoom out to 10% and scroll down once more to advance to **Flows**. You can also use the arrow keys to pan and + and − to zoom.

On step 5, drag a card to another flow. You can also focus a card with Tab, press Enter and choose **Move card to flow**. Pinning is optional. Alt+scroll up over any card or focus it and press + to return to Canvas. Step 6 zooms in on that card for visibility. In the final exercise, **Ctrl+T** creates a temporary card and **Ctrl+K** searches practice cards and commands. Click **Open Kivo** to finish. Practice cards and pins stay in the tour.

Run **Launch Onboarding Preview.cmd** to try the tour separately. The launcher uses a dedicated profile under `%LOCALAPPDATA%\Kivo\FirstFlightPreview` and forces the tour on each launch. Color changes and imports in this window go to that profile. The preview omits the Windows default-browser button. Close the preview before relaunching it.

### Build the Windows package

With the Kivo Firefox artifact built under `firefox/obj-fly/dist/bin`, use Visual Studio 2022 C++ Build Tools, Python 3 and the NSIS toolchain under `.mozbuild/nsis`. From the project root run `.\packaging\build.ps1`. It stages a copy of the current artifact, applies branding and builds the installer. The Firefox application GUID is retained for extension compatibility. Windows registration, profile storage and link routing use Kivo identities.

After packaging, run `python packaging/check.py` to open a disposable desktop session and test HTML and HTTP handoff. This temporarily changes the staged profile and remoting names. Do not run it during packaging. The test creates a separate KivoTest profile.

## Run the prototype

Double-click **Launch Fly Mode.cmd**. On its first launch the local Nightly build opens 12 public sites in Web, Development, and Explore. Later launches use Firefox session restore in flows-profile. Older demo profiles are independent. Use public test pages only. This development snapshot retains browsing data and has no managed update channel.

## Kivo settings

Click the gear or press **Ctrl+K**, type **setting** and press Enter. The search field starts focused. Type **sleep** to highlight the timer in General. Use the arrow buttons beside the count or press ↑ and ↓ to cycle matches across sections, Enter to focus a match, and Ctrl+F to return to the field. Tab and Shift+Tab cycle through controls. Left and right switch tabs or change the focused timer or slider. Escape clears the query, then closes settings.

To go straight to an option from Ctrl+K, try **workspace canvas**, **flow accent**, **settings gap** or **shortcut sleep**. Opening a setting focuses the control without changing its value.

- **General** controls close confirmation, new card width, bookmarks, snapping and sleep. It also opens diagnostics and Firefox settings.
- **Appearance** has three color scopes. **Defaults** sets profile colors. **Workspace** changes the accent and canvas background of the active workspace. **Flow** changes the active flow's accent. Each flow inherits its workspace accent until overridden. Use **Use workspace accent** or **Use defaults** to remove overrides. Workspace and flow colors are saved with the window's layout.
- **Card shape** applies across workspaces. The gap ranges from 0 to 32 px in steps of 2. Dragging updates the preview, then releasing resizes the canvas once. Explicit page dimensions stay fixed. Corner radius ranges from 0 to 32 px. **Reset global defaults** restores the profile colors, 10 px gap and 12 px radius, leaving local overrides intact.
- **Shortcuts** lists the configurable commands. Click a binding and press a new combination, or Esc to cancel. Use Ctrl or Alt with a letter, number, arrow, Enter or function key. Shift is optional. F1 through F12 can also be used alone when available. Default combinations stay reserved for their original actions so individual resets always work. Firefox, extensions and the OS may intercept some combinations. Use ↺ beside an action to restore its default or **Reset all shortcuts** to restore the whole list.

The shortcuts in this guide are defaults. Alt mouse gestures, in-menu navigation and Firefox's other built-in shortcuts are separate from the command bindings.

## Flows settings

Use the gear in any row, including an empty or collapsed flow. Edit the name and press **Rename** or Enter. Accent changes and the default container for new cards save immediately. **Use workspace accent** removes a flow override. Changing the default container keeps existing cards signed in. Clicking the flow name still opens quick rename.

The gear beside **New flow** controls Flows across the profile. New profiles use Grid with Compact previews. Compact, Standard and Large widths are 200, 280 and 360 px. Custom accepts widths from 112 to 560 px. Rows and Grid preserve an 8:5 card ratio. The Compact layout shows icons and titles only. Choose a solid base color or enable the gradient and set its upper-left and lower-right colors. **Reset Flows appearance** restores the original background, Grid layout and Compact size. These controls leave live card dimensions and canvas colors alone.

Use Tab or Shift+Tab in Flows to reach a gear and Enter to open it. Inside the panel use Tab or arrows to navigate and Escape to dismiss. In Ctrl+K, try **Flows card size**, **Flows gradient** or a flow name followed by **accent** to target a row in the current workspace.

## Search and commands

Press **Ctrl+K** in the canvas or Flows. Type part of a title, address, workspace, flow, split card or container. Combine terms such as `development github`. Open cards appear first. Use **↑** and **↓**, then **Enter**, or click a result. Choosing a card takes you to the live page, expands its flow and selects the matching pane in a split card. **Escape** dismisses the palette.

**Cards** limits results to the current window’s open pages across all its workspaces. **Library** searches local HTTP and HTTPS bookmarks and history after two characters. Private windows skip the library. **Ctrl+Enter** runs a web search with Firefox’s default engine in a new card. **Ctrl+E** retains Firefox's native search shortcut on Windows.

Press **Tab** or **Shift+Tab** to cycle filters in either direction while keeping your query. Split cards appear alongside individual pages. Choose a split card to return to its last active pane. Type **>** or select **Commands** to see actions. Try `>fit`, `>pin`, `>sleep`, `>workspace` or `>diagnostics`.

## Peek

Shift-click a regular website link to preview it over the canvas. Pinned cards also preview external links on a normal click. Same-site links keep their usual behavior. Both triggers can be changed independently in **Kivo settings → General → Peek**. Switch off Shift-click to restore the Firefox new window shortcut. Ctrl-click and middle-click retain their usual behavior.

Use Back and Forward within the preview. **Keep** turns the live page into a card in the original flow and connects it to the source if automatic connections are enabled. The split icon adds the page alongside its source. The pin icon keeps and pins the new card. Escape, Ctrl+W, the close button or a click on the shaded backdrop dismisses it. Unkept previews are excluded from workspace restore and dismissing one does not add a closed card to undo history.

Peek uses your source card's Firefox container. Visiting a page can still affect browsing history, cookies and site data. It handles ordinary top-level HTTP and HTTPS links. Embedded frames, downloads marked by the page, forms, named window targets and site-scripted navigation may use normal browser behavior.

## Card menus

Right-click a header, sleeping card or Flows tile. Right-click inside a live page for Firefox’s usual menu. Use ↑ and ↓ to select an action, Enter to choose it and Escape to go back or dismiss the menu.

**Move card to flow** lists other flows in this workspace. **Move card to workspace** asks for a workspace and then a flow. Selecting the flow completes the move. For a split card, the same actions move all panes together. A background move keeps your current workspace open. Moving the selected card to another workspace follows it there. **Create split card with** puts the card beside the chosen partner in the partner’s flow. Enter a name to finish.

Move, pin, dimensions and fit apply to the whole split card. Duplicate, container changes and close target the page named in the menu. A duplicate starts as a separate unpinned card alongside the original. Sleep affects the whole tile in Flows and the active page from a live split card header.

## Close and recover cards

Hover a card in the canvas or Flows and press **Ctrl+W**. Empty space does nothing. A split card in Flows targets its active page. On the canvas you can target a specific pane. The card’s × uses the same confirmation. **Escape** cancels. **Do not show this again** takes effect after a confirmed close. Restore the prompt under **Kivo settings → Ask before closing cards**. Closing the last card leaves a blank card in the window.

**Ctrl+Shift+T** uses Firefox’s recently closed list. For cards closed in this build, the browser saves the workspace, flow, nearby cards, dimensions, pin and split card layout with the closed tab. Reopening a pane can rebuild a dissolved split card with its surviving sibling. Closing and undoing keep the current workspace, canvas zoom and position, or the current Flows overview. A restored card in another workspace returns there in the background. Scroll positions stop at the new content bounds if a row becomes shorter. Recovery depends on Firefox retaining the closed tab. Empty drafts and cleared history may have no recovery entry.

## Sleeping cards

Kivo settings lets you turn automatic sleep off or choose 5, 15, 30 (default), 60 or 120 minutes. Firefox unloads one eligible offscreen page at a time during idle checks. **Sleep inactive cards now** skips the time limit in this window. Visible cards, pins, busy pages, detected playback and calls, and pages with unload handlers or saved form data are protected. Pin a card to keep a background task running.

Sleeping pages have dimmed grayscale icons in the sidebar and pinned grid. Hover over a card to check its sleep status. Sleeping pages keep their canvas positions. Panning and zooming past one leaves it asleep. Click it, choose it from search or Flows, or zoom one step past 100% to align and wake it. A dim preview appears when a recent image of that document is available. Firefox restores the tab with its history and container. Unsaved application state in JavaScript can be lost on reload.

**Settings → General → On startup** controls which pages load when a session is restored. **Active card only** is the default. Only the selected page in each window loads immediately, including when a split card is selected. Pins remain available. **Previous state** reloads pages that were awake and leaves the others asleep. **All cards** lets Firefox load the entire session. These settings take effect on restart. A profile from an older version has no saved sleep markers, so use Active card only for its first launch.

In the zoomed-out canvas, drag the right edge, bottom edge or lower-right corner of a simplified card to resize it. Resize snaps to the edges of other cards across expanded flows. Hold Shift to bypass snapping. The maximized header hides the alignment and connection controls. Back and forward appear when the page has history in that direction.

Hover a page and press **Alt+Shift+Z** to sleep or wake it in place. The light outline shows the pointer target. The green outline shows selection. On the canvas, point directly at an individual pane. In Flows the shortcut sleeps all eligible pages in a split card. Repeat on a fully sleeping split card to wake all pages. A partially sleeping split card shows the count and lets you retry the remaining pages. **⋯ → Sleep this page** and the shortcut both work on pinned cards. Bulk and automatic sleep still skip pins.

Firefox needs one awake page selected, so sleeping the active page moves selection to another awake page in the same workspace. Waking by shortcut leaves selection alone. If Firefox reports form data, save your work first. A second **Alt+Shift+Z** on the same page within four seconds accepts the risk of losing unsaved form edits. Playback, calls and Firefox's own discard checks still apply.

**Alt** controls canvas panning and zooming. Space remains available to websites for playback, text entry and scrolling.

## Card history

Open **Card history** in Flows or search for it with **Ctrl+K**. Search by title, workspace, flow, action or displayed date. Expand a page count to see the titles involved. The newest 150 entries belong to this window and follow Firefox session restore. Private windows keep their list in memory. **Clear history** clears only this list.

Filter by **Deleted flows**, **Deleted workspaces**, **Closed pages** or **Moves**. Search works within the selected filter. A flow or workspace deletion counts as one entry, including in **Closed pages**. Expand the page count and choose **Restore** beside a single title, or use **Restore** on the deletion entry to reopen all available pages together. Pages already restored individually are skipped. The available count reflects Firefox's closed-page retention. Older deletion entries require a complete matching set of page records.

Choose **Undo** on a move, reorder or deletion that kept the cards. **Redo** appears on the original entry. Both actions add dated records. An action is disabled if the affected layout has changed. Undo newer moves first to avoid overwriting later edits. Closing pages uses Firefox recovery instead. Choose **Restore** on an individual closed page while Firefox retains it, or use **Ctrl+Shift+T**. Webpages keep Ctrl+Z and Ctrl+Shift+Z.

In Flows, click the arrow on either edge of a long row to scroll through it. Arrows disappear at the end of the row.

Run `python smoke.py --settings --history` to check row scrolling, layout history, recovery and restart persistence in a disposable profile.

## Arrange your workspace

Open the workspace switcher at the top left to create or switch workspaces. Each gear opens that workspace’s name, colors and container defaults without switching workspaces. The switcher shows the workspace accent even when the active flow overrides its own accent. Each workspace has its own flows, pins, selection and canvas position. All workspaces share one Firefox window and profile. Firefox shortcuts such as Ctrl+Tab can cross workspaces.

In Flows, open the gear on the row you want to move. **Move flow to workspace** takes the row, its settings and all cards to another workspace. Moving the last flow leaves an empty Home flow behind. **Move all cards to flow** appends the cards and split cards in order to an existing flow in this or another workspace, leaving the source flow empty. Review the source and destination before confirming. Existing pages keep their containers.

Use **Delete flow** in the row gear to move its cards into another flow, including one in another workspace. Use **Delete workspace** in the workspace gear to transfer all its flows together. Matching flow names get a number so both rows stay separate. To close the pages instead, check the close option and confirm. This includes pinned and sleeping cards. Firefox can ask about unsaved work before the batch closes. Ctrl+Shift+T can recover individual pages while Firefox retains their history.

One workspace must remain. Removing its last flow creates a Home flow. If you close the last pages of the active workspace, a new tab keeps the window open.

Choose a workspace container and optionally override it per flow. **Inherit** follows the workspace, while **No container** explicitly uses the ordinary browser session. These defaults apply to Ctrl+T and the new-card buttons. Links continue to follow Firefox’s opening rules. Moving existing pages or changing defaults preserves the current sign-in. To change one page, click its **…** button, expand **Page container** and choose an action such as **Reopen in Work**. Save edits first. This starts a new navigation to the current URL without the old history or form state. Pages in one split card can use different identities. Containers are unavailable in private windows.

Drag the bottom or lower-right handle to resize a card vertically. The bottom edge snaps within 10 screen pixels of either immediate neighbor. A mint line marks the match. Hold Shift while dragging to bypass snapping. Pages line up at the top and the tallest card sets the next flow’s position. The **…** menu takes exact viewport dimensions at 100% Firefox page zoom. For a split card the width is the entire card width. Fit to window is temporary. Zoom hints hide after three seconds. **Copy viewport** captures the page area including parts of a tall card beyond the window. **Copy full page** uses the document bounds. Both copy an image without the card frame. Limits are 64 megapixels and 32,767 device pixels per side. Lazy content, independently scrolling regions and virtual lists can still require manual scrolling or viewport changes.

The flow named at the top remains the destination while panning across other rows. Ctrl+T centers the new card at the current zoom and shows the flow name above the Firefox editor. New cards follow the available window width until you resize them. Existing cards keep their widths. Click **×** in a card header to close that specific card, including a background card.

In **Flows**, drag a card onto the center of another card and name the split card. Drop near either edge to reorder instead. The target’s pages come first, followed by the dragged pages. You can drop onto an existing split card to add more pages. Escape cancels the split card prompt.

Split pages share one card, one pin and one address bar. Click a page to use its address and navigation controls. Drag an inner divider to redistribute space between neighboring pages. Double-click it to equalize all pages. The outer handle scales the split card while preserving the proportions, which also survive a restart. Split card pins show the first two icons and include a count for larger split cards. Click the **split card name and count** to switch pages, rename the split card or separate its pages and recover the individual widths. **×** closes just the active page. Split cards with only one page left become ordinary cards.

### Freeform canvas

Drag a header or zoomed-out tile to place a card. Your first move saves the row layout as individual workspace positions. Moving a card on the canvas leaves its flow unchanged. A split card moves as one unit.

- Snap to the 32 px grid or nearby edges. Hold Shift after starting a drag to bypass snapping. Press Escape to cancel.
- Shift-click headers or tiles to select multiple cards, then drag one of them. Click empty space to clear the selection.
- Right-click a header to lock its position. Right-click empty canvas to change snapping, fit the workspace or selection, auto-organize, or undo the last layout change.
- **Auto-organize canvas** arranges cards by flow, wraps long rows and skips locked cards. **Ctrl+K** also offers layout commands. Positions survive restart. Each workspace retains one layout undo while the window stays open.

### Settings

Open **⚙ Kivo settings** beside the plus button to change the default width, show the bookmarks toolbar, open diagnostics or jump to Firefox settings. The optional **Center nearest card after a drag** snaps the canvas to the nearest row and card center without changing selection or zoom. Free panning is the default.

Right-click the sidebar background or choose **Sidebar settings** from a sidebar card menu to set the edge, opening behavior, active card tracking and header and sidebar colors. **Use matching accent** updates the default accent while preserving flow and workspace overrides. **Reset frame** restores the native header and default sidebar. Hover a sidebar row to use the sleep or wake shortcut (Alt+Shift+Z) or close shortcut (Ctrl+W). The sleep shortcut targets a whole split card on its parent row and an individual page on its child row.

Click the pin beside a card address to add it to **Pinned** at the top of the Cards sidebar. The grid wraps across rows. Drag icons to reorder them within the workspace. Right-click a pin for card options. With the sidebar closed, click the toolbar pin or hold it and drag onto an icon to jump there. Release outside the grid or press Escape to cancel. **Configure pins** lists pins by flow with an × to unpin without closing the card. Closing a pinned card individually always asks for confirmation.

### Connections and the Cards sidebar

Press **Alt+Shift+B** for the sidebar. Choose **All flows** or a single flow beside the workspace name. Pins stay available across the workspace. Unpinned cards appear under their flows. When a pin has connected children, a branch such as **From Reddit** keeps those links together. Expand a split card to focus one page. Drag the inner edge to resize the sidebar. The footer lets you collapse or expand the visible flows and create a card in the filtered flow or, with All flows selected, the current flow.

Choose **Page** to fit a web card to the available window or **Canvas** to see cards on the dotted background. Switching views keeps the card’s position on the canvas.

- Open a link in a new card (for example, Ctrl+click). When Firefox identifies an opener, Kivo adds a solid parent connection. A fresh Ctrl+T starts independently.
- Drag the chain icon on a header or zoomed-out tile onto another card for a dashed **Related** connection. Click the icon to connect by name, jump to a connected card or remove a link. Lines appear when both endpoints are on the canvas.
- Each card has one home. If a child belongs to another flow, its parent shows a shortcut with the destination flow. Use the shortcut’s **… → Remove connection** to unlink without closing the page. Related links appear under both cards.
- In the sidebar, drop on a row center to change the parent while keeping the home flow. Drop along a row edge to reorder at its level, or on a flow heading to move the card. Changing flows preserves canvas coordinates. Only cards in the same workspace can show a connection.
- Use **…** on a parent to select and frame, organize, sleep, wake or close its branch. Branch actions include descendants in other flows. Related links stay independent. Closing a branch asks for confirmation.
- Settings include **Connect links opened in new cards**, **Show connections on canvas** and **Follow active card in sidebar**. Turning off automatic connections preserves existing ones.

**Kivo settings → General → Navigation** controls sidebar behavior and edge. Always open reserves a column beside both Canvas and Flows. Shortcut and Auto-hide overlay the current view. Click a curved branch line to collapse its parent and the small plus to expand it again. Auto-hide responds to hovering along the chosen edge. Shortcut mode hides the edge handle.

| Shortcut | Action |
| --- | --- |
| Alt+Shift+P | Open the pinned grid. |
| Alt+Shift+B | Toggle the sidebar. |
| Alt+Shift+Q | Switch back to the last active card and its remembered view. Repeat to switch between the two cards. |
| Alt+Shift+R | Open recent cards across this window’s workspaces. Repeat or use arrows to highlight, Enter to open, Escape to cancel. |

These shortcuts can be rebound. Recent selections are kept in memory for this window. Ctrl+K also lists these actions.

The Flows gear offers **Rows** for horizontal strips, **Grid** for wrapping previews and **Compact** for wrapping icons with labels. Each flow’s gear can override the layout or inherit **Default**. Layout changes leave the canvas arrangement intact.

Alt+scroll below 35% shows labeled tiles. Larger tiles can use a cached preview. At 10%, scroll down once more for Flows. Click a tile to align that card.

Click the flow name above the new-card address field to choose a different destination. With the editor focused, Escape cancels an untouched blank card and returns to the previous selection, pan and zoom. After typing, Firefox handles Escape normally. Existing cards and pinned cards are protected from blank-card cancellation.

In Flows, use **▾** beside an inactive flow’s card count to collapse it and **▸** to expand it. Collapsed flows keep their tabs open, disappear from the canvas and are skipped by vertical navigation. Selecting a card in a collapsed flow through a shortcut expands that flow. Select another flow before collapsing the current one.

Open Flows with **Ctrl+Alt+S**, **F8** or the current flow name at the top left. Resizing the window keeps your highlighted card in Flows. Click **+ New flow**, type a name, and press Enter. Click an existing name to rename it. The + next to a row opens a new card in that flow. The + beside the top-left flow name and Ctrl+T add a card to the current flow.

Drag a tile within or between rows. A mint line marks insertion before another tile. Drop on the empty space or the right half of the last card to append. Hold near an edge to scroll during the drag. Scroll the overview vertically for more flows and horizontally within long rows. The × on an empty flow removes it. Changes take effect immediately. Escape cancels navigation and keeps edits.

Drag a flow name or its dotted handle up or down. The horizontal mint line marks the drop position. Dropping in the top half inserts above that row and dropping in the bottom half inserts below it. Firefox saves the row order with the session. A simple click on the name still opens Rename.

| Control | Action |
| --- | --- |
| Drag a card’s right edge | Resize up to 8,192 CSS pixels. Zoom out to drag beyond the window. Focus the handle and use Left or Right for 32-pixel steps. Double-click resets. |
| Alt+Shift+Left / Right | Move inside the current flow. |
| Alt+Shift+Up / Down | Resume the last selected card in the next nonempty flow. For an unvisited flow, use the closest available column. |
| Drag a card header | Move the card. Hold Alt to pan the canvas. |
| Shift+wheel over a page or header | Pan horizontally across the cards. Ordinary wheel movement over a header pans smoothly too. |
| Alt+left drag over a page | Hold Alt before pressing the mouse button. Pan across the live canvas. Repeated drags start exactly where the last one ended. The active tab stays selected until you choose another. |
| Alt+wheel | Zoom the canvas around the pointer between 10% and 100%. At 10%, scroll down again to open Flows. Pause briefly between gestures on a trackpad. The first Alt+scroll up over a preview returns to the map at 10%. Another tick zooms in. Over a gap the highlighted card is used. |
| Alt+wheel up at 100% | Align the card under the pointer. One more inward tick temporarily fills the browser content area with that same card. Move the pointer to a different card to align it instead. |
| Alt+wheel down while maximized | The first tick restores the aligned card at its normal width and 100% zoom. The next tick zooms out. Escape or the target also restores the aligned view. |
| Escape or the bottom target while panning freely | Return to the selected card at 100%. |
| Target button on a card | Select and align that card at 100% zoom, limited by the end of its row. |
| Alt by itself | Keep the menu bar and viewport unchanged. Firefox menus remain available through the toolbar. |
| Ctrl+Shift+F9 | Open the performance window for this browser window. |
| Ctrl+K | Search cards, bookmarks and history or run a command. |
| Ctrl+Shift+F8 | Mark a hitch in a recording while the browser has focus. |
| Ctrl+Alt+S or F8 | Toggle Flows. WASD or arrows explore, Enter or click selects, Escape cancels. |
| Alt+Shift+Enter | Fit the selected card or split card to the window. Press again to restore its aligned size at 100%. |
| Alt+Shift+Z | Sleep or wake the page under the pointer in the canvas or Flows. |
| Ctrl+Shift+T | Reopen the last closed card with its saved layout. |
| Alt+drag in Flows | Scroll only the starting row horizontally. Use Alt+scroll down to move down the overview. |
| Alt+wheel in Flows | Scroll down through flows. Scroll up over labels or gaps to move back, or over a tile to zoom into it. |

Click a card’s address or press Ctrl+L to edit the selected page with Firefox’s native address bar. The editor opens over the header and expands for narrow cards. Near a window edge it moves inward to keep suggestions accessible. The left and right arrows navigate the card’s browsing history. The circular arrow reloads and becomes Stop while loading. The outer chevrons move between cards. Each window has its own flow list and card order, independent of Firefox’s internal tab order. Native Firefox shortcuts such as Ctrl+Tab can still use Firefox order. Native split groups and native pinned tabs interrupt the live strip. Flows captures visible previews and scales the live browser layer on selection. Reduced motion skips transitions.

## Returning to a flow

Firefox session restore saves each manually sized width with its tab, plus the last selected card and its horizontal position within each flow. The browser always restores the resizable card layout, including profiles that previously used full-width mode. A double-click on the resize handle returns the card to automatic sizing. Opening an older session preserves its flows and starts previously unsaved widths at the default. Private windows keep these settings in memory only.

The canvas uses one horizontal origin for all rows. A short row can have empty space to its right. While dragging, Firefox translates the whole deck inside a fixed viewport. A 120-pixel buffer prepares nearby pages when a drag starts or the viewport reaches an unmounted page, and recently visible pages stay mounted for up to half the shorter viewport dimension during direction changes. At 51% zoom or below, or up to 80% zoom with six or more available cards across the expanded flows, a drag temporarily holds the current image of eligible background pages in memory. The selected card stays live. Private windows, tabs playing audio or sharing, and pages without preview permission stay live. After movement stops, Firefox prepares eligible images one at a time in idle callbacks. Dragging starts immediately and prepared images appear on the next animation frame. On release the live pages reappear immediately. Images from cards that just went off screen can also be reused for up to 10 seconds from capture, with a budget of 12 megapixels (about 48 MiB of RGBA pixels per window). Scrolling, navigating, resizing, changing zoom or selecting the page invalidates the corresponding image. Dynamic background content may look slightly out of date while panning. Set `cardbrowser.preparePan` to false to disable advance preparation for comparisons. Free panning is temporary and does not change the active tab. Arrow navigation and clicking a tile in Flows return the rows to level. Escape from Flows preserves the previous canvas view. The sidebar opens and closes without the native transition while live cards or Flows are visible. Firefox manages scroll positions inside individual webpages.

Alt and Shift clicks keep their normal webpage and Firefox behavior. An Alt drag begins after three pixels of movement. The launcher invalidates Firefox's startup code cache so frontend changes are picked up even when Mozilla's build ID stays the same.

Close the demo before rebuilding or relaunching.

## Rebuilding

### UI icon conventions

Use SVGs for control icons. Keep the icon separate from the label so it stays centered across fonts and display scales. Reuse `kivo-chevron.svg` for disclosures and submenu navigation, rotating the mask for other directions. Settings action rows already supply their trailing chevron. For an action such as Open, use the shared `next` SVG from `library.js`. Give icon-only buttons an accessible name and center the SVG in the button.

Run `python new_tab_test.py` and `python default_flow_test.py` to check search button alignment and the Settings row in disposable profiles.

### Build steps

From a fresh checkout, prepare the upstream source once before running the build scripts. The installer, Firefox tree, browser profiles and sync folders are excluded from this repository.

```powershell
git clone --no-checkout --depth 1 https://github.com/mozilla-firefox/firefox.git firefox
git -C firefox fetch --depth 25 origin d1465cfe71183d702a80ed5c2897b87b83e9f5ba
git -C firefox checkout --detach FETCH_HEAD
```

Upstream [mozilla-firefox/firefox](https://github.com/mozilla-firefox/firefox/commit/d1465cfe71183d702a80ed5c2897b87b83e9f5ba) is checked out in `firefox` at that revision with 25 commits of history. MozillaBuild 4.2.1 is installed at `C:\mozilla-build`. Run PowerShell from this folder.

- `./build.ps1 -Bootstrap` prepares the toolchain cache and runs the artifact build.
- `./build.ps1` runs the regular build.
- `./build.ps1 -Fast` refreshes frontend files after changes. Edit the top-level flows.js, live-cards.js, fly-mode.js fly-mode.css and both CardInput actor modules. The script copies them into the checkout and inserts packaging, startup and panel activation hooks.
- `python smoke.py` tests the build against public sites and writes fly-test.png and cards-test.png. Only test launches enable privileged Marionette automation. It uses a temporary profile and local dynamic port. Network speed can affect the capture assertions.
- `python smoke.py --desktop` opens a temporary desktop Firefox instance with the same test-only automation settings and tests gestures including a Windows wheel event. When another window covers the test point, the test reports a skipped native wheel check and sends the gesture directly to the remote webpage.

### Recording a hitch

Press **Ctrl+Shift+F9** in the browser, or use **Launch Performance.cmd** when the browser is closed. Move the diagnostics window to the side or another monitor. Click **Record**, pan and zoom as usual, and press **Ctrl+Shift+F8** whenever a hitch stands out. Click **Stop & save**, then **Open folder**. Recordings are JSON files in `flows-profile/CardDiagnostics` for the normal launcher. Each recording stops after 10 minutes. Close the diagnostics window to stop measuring.

The monitor reads the browser display's refresh rate and plots the longest UI callback gap in each half-second. At 240 Hz the budget is 4.17 ms. Presented FPS counts Firefox compositor presentations. UI callbacks/s counts browser animation callbacks. Pan updates/s counts camera updates during a drag. These rates can differ when a page is animating, the pointer is stationary, or the mouse reports less often than the display refreshes. Gaps above 1.5 times the budget flag possible hitches. A still page can present few frames.

The file contains timestamped interaction markers (including new-card creation, flow changes in the editor, blank-card cancellation, wheel alignment, temporary maximization and zoom-out restoration) and half-second samples with frame intervals, UI callback gaps, pan update offsets, input counts and timing offsets, layout durations, panel counts, temporary pan frame counts, the number of prepared images at each event, zoom, focus, viewport dimensions and display information. All times except the start date are in milliseconds. An unavailable compositor interval sample is null. Traces contain no page content, URLs, titles, keystrokes or mouse positions. No trace is uploaded. Run `python smoke.py --desktop --diagnostics` to exercise the window and verify a temporary saved trace.

### Measuring canvas motion

Run `python smoke.py --desktop --perf` to measure the transition from Flows, two identical drags at 35% zoom and a drag at 100%. Add `--static` for twelve plain pages served only on loopback. Use `--burst` for two 7.5-second high-rate drags with 14 tabs at a window size of 1707 by 1330. For these longer runs the Firefox compositor buffer can wrap. Use translation counts and UI gaps for comparison when no compositor samples are available. The test runs in a temporary profile. Compare runs at the same display refresh rate and window size. The mouse trajectory is automated and its input rate may differ from your hardware.

- `present95` and `presentOver33` use Firefox compositor frame intervals in milliseconds, excluding the first idle interval. A static scene may have fewer presented frames.
- `p50`, `p95`, `worst` and `over33` describe browser window animation callback intervals. Long callback gaps can delay input even when the compositor continues an animation.
- `previewMoves` counts preview canvases used for the handoff. `translations`, `styles` and `tree` count observed style and child-list mutations in the deck. They are not frame counts.

The headless test checks 12 previews, keyboard selection, TabSelect counts on cancel and commit, live zoom, modified webpage clicks, zoomed dragging over selectable text, hovered tile selection, the canvas zoom limit and Flows round trip, keyboard navigation, stable viewport height on Alt taps, pointer resizing, document retention, header navigation, creation and renaming, drag and drop, uneven rows, sidebar toggling, and session restore including widths, pan and selections. Desktop frame pacing and behavior on high-DPI displays still need evaluation. The investigation documents describe longer-term work.




Run `python smoke.py --settings --navigation` to exercise the pin gesture, sidebar, recent cards, zoomed-out tiles, layouts and restart in a temporary profile.

Run `python smoke.py --address` to exercise the native editor with local test pages. Use `python smoke.py --static` for the navigation and session restore suite without external sites.

To compare pan startup with and without idle preparation, run `python smoke.py --desktop --perf --burst --startup --compare`. This alternates the setting for eight 2.2-second drags in a temporary profile. The first500 field counts deck translations in the first half second. It does not measure presented frames.

Run `python smoke.py --zoom-steps` to test 100% alignment, temporary maximization, restored sizing, fast wheel input and panning back from a sparse row with local test pages.

Run `python smoke.py --zoom-burst` for eight round trips across 12 local pages. It reports toolbar mounts, distinct mounted toolbars, selected control attribute mutations and time spent in the card layout function. It checks for duplicate controls and repeated toolbar creation. Use the same window size and workload for comparisons. These timings exclude compositor and display latency.

Run `python smoke.py --settings --dock` to test left and right docking, clickable branches, live connection routing and resizing.

Run `python smoke.py --settings --links` to test opening links in new cards, manual connections, cross-flow references, branch arrangement, undo and restart recovery.

Run `python smoke.py --settings --free` to test moving live cards and zoomed-out tiles, multi-selection, snapping, locking, canvas commands, undo, split cards and layout persistence in a temporary profile.

Run `python smoke.py --groups` to test canceling a split, creating it, switching between live pages, pinning, restarting and separating pages with local test pages.

Run `python smoke.py --spaces` for workspace switching, container inheritance, page reopening, variable row heights, drag handles, screenshot dimensions and session restore. The test renders the image in memory without writing to the clipboard.
