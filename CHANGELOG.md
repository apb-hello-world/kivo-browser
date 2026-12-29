# Kivo changelog

## Beta 1.5 · Switch between Flows, Page and Canvas from one toolbar

### New features

- Choose Flows to browse your workspace, Page to use the address bar or Canvas to arrange cards. The toolbar changes with the view.
- Use Find on Canvas to jump to a card, group, note or file. Previous View takes you back to where you were.
- Open two pages side by side even when they belong to different Flows or groups. Each page keeps its original location and sign-in container.
- Kivo Sync now shares bookmarks, Read Later and browsing history by container. These categories start enabled during setup. Review them on each device in Settings → Sync → Sync providers.

### Improvements

- Find pinned extensions, Kivo settings, profiles and the browser menu at the bottom of the sidebar. Open Help → About Kivo to check for updates.
- Create notes, add files and undo layout changes from the Canvas toolbar. The updated first-run tour walks you through the new controls.
- Browse bookmarks across all containers or filter by container. Open Library → Trash to restore closed pages, notes and files.
- Open a link sent from another device in a temporary card. Choose Keep to add it to your workspace.

### Bug fixes

- A page waiting for you to confirm a closure from another device no longer holds up sync for the rest of the workspace.
- Deleting a synced bookmark now removes it from other connected devices too.

## Beta 1.4 · Separate accounts by workspace, Flow or card

### New features

- Open the workspace switcher and choose Manage containers. Share one sign-in across projects or give a workspace, Flow or individual page its own container.
- Named containers keep their own bookmarks, reading list and browsing history on this device. Your existing bookmarks and history remain in No container.
- Sync carries container assignments between devices. Sign in to websites separately on each device. If a workspace is deleted elsewhere, you can keep a local copy or remove it here.

### Improvements

- Choose a default Flow for each workspace. Opening a new card stays in your current workspace.
- Select Pinned alongside other cards and groups to move them together on Canvas.
- The sidebar keeps child pages nested under their parent and shows manual connections as a count. Open the count to visit a related card.

### Bug fixes

- A fast scroll during the Canvas lesson now stops at each step so you can see the difference between zooming, aligning and fitting a card.

## Beta 1.3 · Connect cards, notes and groups on Canvas and review agent actions together

### New features

- Hover over a web card, note or group and drag Quick Connect to another item. Click the button to manage connections. Links drawn from notes leave the note text intact.
- Select whole groups alongside other cards on Canvas and connect a selected pair.
- Review several form edits in one MCP prompt. You can allow routine actions for a site during a session or enable automatic approval for a trusted connection. Form submissions and flagged actions still need your approval.
- Find temporary agent cards in a dotted section under their flow. Open one to keep it or choose Keep all. A separate permission lets an agent close unused cards from its own session.

### Improvements

- Quick Connect highlights the destination and previews the route. The line favors the side you drag into. Drag a segment to adjust it. Hold Ctrl on Windows or Command on Mac while dragging to bypass snapping.
- Resize handles stay easier to grab as you zoom out. Quick Connect stays visible briefly as you move off a card.
- The MCP button counts waiting reviews. Requests stay queued while the client remains connected. Click MCP again to close the activity menu.

### Bug fixes

- Checkbox and radio button edits now trigger website validation more reliably. Kivo cancels pending edits if you switch away from the target card or change a requested field.

## Beta 1.2 · Keep favorite sites awake and organize notes more easily

### New features

- Right-click a web card and choose Never sleep this website to keep cards on the same host awake. Manage exceptions in Settings → General. You can still put an individual card to sleep manually.
- Use Flow in a note’s header to move it. Right-click the header and choose Link to note or card to add a reference.

### Improvements

- Sleeping cards keep their icon colors by default. You can turn grayscale back on in Settings → General.
- Group headers now have a visible grip to show where to drag the group.

### Bug fixes

- Fixed right-click Paste in the invitation code field during first launch.
- Fixed Float windows opening partly off-screen on setups with multiple monitors or different display scales.
- Selecting and copying text in a note’s reading view now stays within that note.

## Beta 1.1 · Automatic updates on Windows and Mac

### Bug fixes

- Fixed an error that stopped Kivo from checking for updates.
- If you installed Beta 1, download Beta 1.1 manually. Quit Kivo and install it over your existing copy. On Windows, choose the same installer as before. Keep your existing profile.

## Beta 1 · Welcome to the Kivo beta

### New features

- Kivo is available for Windows x64 and Apple silicon Macs. Enter the code from your invitation email when you first open Kivo. Each code activates one profile.
- Use Page view for everyday browsing. Switch to Canvas to arrange live sites, notes and files side by side.
- Organize cards into flows and collapsible groups. Search inside a group or open it in Focus mode.
- Keep a page or note above other apps with Float. Save bookmarks and reading lists in the Library.
- Use optional encrypted Sync to take your work and note history between devices.

### Improvements

- Choose how to open dropped files, compare earlier versions of a note and manage which pinned sites appear on your canvas.
- Kivo explains when protected playback is unavailable on Spotify or Netflix.

### Performance

- Pan across live pages more smoothly and let inactive cards sleep. You can keep pinned cards awake in Settings.

## Preview 53.12 · New cards stay near your work

### Bug fixes

- New cards look for room beside visible cards in their flow or near the other items in view. Hidden pins and cards inside collapsed groups no longer push them across the canvas.

## Preview 53.11 · Open downloads and keep new pins off the canvas

### Improvements

- Open a completed file from its notification or from Downloads in the Library.
- New pins stay in their flow and appear in the sidebar. Choose Manage next to Pinned to show them on the canvas too. Existing pins keep their settings.

## Preview 53.10 · Protected playback in the beta

### Improvements

- Spotify and Netflix pages now explain why playback is unavailable in the beta. You can still go back, navigate elsewhere or close the card.

## Preview 53.9 · Spotify playback diagnostics

### Improvements

- A temporary Spotify diagnostics command can record two minutes of playback events and request outcomes for one card. You choose whether to save the report locally.

## Preview 53.8 · Mouse wheel zoom on Mac

### Bug fixes

- Quick turns of the mouse wheel with Option held now zoom smoothly at your chosen speed on the main canvas and in Float.

## Preview 53.7 · Note selection and Mac mouse controls

### Improvements

- Right-click text in a note to cut, copy, paste, delete or select all without opening the editor. You can undo changes.

### Bug fixes

- Selecting across gaps between paragraphs keeps the selection on the lines you drag over.
- On Mac, Option and the mouse wheel zoom the canvas. Control-wheel handles a burst of small movements from a single wheel tick.

## Preview 53.6 · Mac canvas controls and file cards

### Improvements

- Right-click an image card to copy the image to the clipboard.
- Save a copy now shows a notification with a shortcut to the saved file’s folder.

### Bug fixes

- On Mac, full-screen windows keep your chosen sidebar layout.
- Mac canvas zoom handles large mouse wheel increments, and Control–Option clicks no longer open the flow picker.
- Long page titles leave room for the remove button in the connections menu.

## Preview 53.5 · Large workspaces, sleeping cards and Sync

### Improvements

- Turn on Keep pinned cards awake in Settings → General to keep your shortcuts active while other cards sleep.

### Performance

- Kivo does less work when restoring large workspaces, switching flows and editing notes.
- Rolled-up Float windows use less background CPU.
- Automatic Cloud checks reuse verified attachments and skip unchanged file listings on compatible servers.

### Bug fixes

- Full screen hides the sidebar until you need it.
- Editing a note no longer interrupts media playing on the canvas.
- An extension removed after being disabled can appear in Sync review again.

## Preview 53.4 · Canvas panning and settings fixes

### Performance

- Panning at full zoom activates fewer offscreen web pages.
- Temporary images used while panning now stay within the same memory limit during a drag as when the canvas is still.

### Bug fixes

- Arrow keys now adjust the focused number field or dropdown in Settings.
- The default flow selector fits narrow Settings windows even when a workspace has a long name.

## Preview 53.3 · Move notes and toggle media frames

### Improvements

- Drag a note anywhere in overview. Use the header when the text is interactive.
- Hide the frame on images and videos from the header. Hover along the top edge to bring the controls back.

### Bug fixes

- Frameless media now has a square resize handle at every zoom level.

## Preview 53.2 · SVG file previews

### Improvements

- SVG file cards now show the artwork directly on the canvas. Double-click for a larger preview or save a copy of the original.

## Preview 53.1 · File card and flow switcher fixes

### Bug fixes

- File card borders stay visible at fractional zoom levels.
- Small video and GIF cards hide the play button until there is room for it.
- Click the flow chevron again to close the switcher.

## Preview 53 · File choices, faster flow switching and synced note history

### New features

- Drop a local HTML page to open the original or keep a copy. Import plain text and Markdown as notes or keep them as files.
- Search flows from the header or Alt/Option-right-click the canvas to switch flows and create notes or cards.
- Kivo Sync now includes earlier versions of synced notes in the encrypted vault. Compare or restore them from History on another device.

## Preview 52.14 · Simpler web cards

### Improvements

- Web cards keep their icon and title until the live page appears at 35% zoom on the canvas and in Float. Note previews are unchanged.

## Preview 52.13 · Clearer canvas previews

### Improvements

- Notes show text together at 20% zoom and keep their titles readable when zoomed out. Web snapshots appear earlier at 10%.

### Bug fixes

- Wide web snapshots fill the card behind the title.

## Preview 52.12 · Quick access for pinned cards

### New features

- Select Manage beside Pinned or zoom into the Pinned card to choose which shortcuts also appear on the canvas. Unpinning restores the original card.

### Improvements

- Kivo explains when expanding a group opens Focus mode to avoid covering nearby cards.

## Preview 52.11 · Open groups on a crowded canvas

### Improvements

- Groups open in Focus when expanding in place would cover nearby cards. Collapse to return to your previous view.

### Bug fixes

- Hold Shift before or during a drag to detach a grouped card. Shift-click still selects.

## Preview 52.10 · Arrange and separate grouped cards

### Improvements

- Resize expanded groups or fit their frames to the contents.
- Drag from a group list onto the canvas. In expanded groups, hold Shift after starting a drag to remove a card.

### Bug fixes

- Alignment guides now appear while dragging groups with snapping enabled.

## Preview 52.9 · Search and organize groups

### New features

- Search group members by name or URL and drag rows to reorder the list.

### Improvements

- Drag cards between flows and groups and see group colors on pinned icons.

### Bug fixes

- Resize small stacks and keep media titles readable on the canvas.

## Preview 52.8 · Browse collapsed groups

### Improvements

- Zoom in on a collapsed group to scroll through a numbered list of its cards. Expand the group when you want to see its canvas layout.

### Bug fixes

- Collapsed groups now scale with neighboring cards and keep the stack edge inside their bounds.

## Preview 52.7 · Recognizable cards at a glance

### Improvements

- See cached page images with readable titles and formatted note previews on the canvas and inside collapsed groups.

## Preview 52.6 · Readable compact groups

### Improvements

- Collapsed groups keep their name, count, controls and preview labels visible even at minimum zoom.

## Preview 52.5 · Zoom into card groups

### Improvements

- Zoom into a collapsed group to work with its cards. Zoom back out to return to the compact view.
- Small groups show icons and larger previews have a height limit.

### Bug fixes

- Group controls no longer cover temporary cards such as What's New.

## Preview 52.4 · More previews in larger groups

### Improvements

- Zoom in or resize a collapsed group to see more cards without expanding it.
- Sidebar groups sit under their flow, with matching arrows and aligned counts and actions.

## Preview 52.3 · More room around grouped cards

### Improvements

- Expanded groups keep space around the cards as you zoom out. The gradient header stays in place when you hover or use the keyboard.

## Preview 52.2 · Resize and zoom collapsed groups

### Improvements

- Resize a stack by dragging its edges or corners. The cards inside keep their sizes and positions.

### Bug fixes

- Scrolling over a stack zooms the canvas gradually. At 100%, scroll in to align the stack, then again to expand it.
- Removed the duplicate Expand button and the heavy bar above distant groups.

## Preview 52.1 · Clearer card groups

### Improvements

- Group menus now show one action per row, with icons and keyboard navigation.

### Bug fixes

- Group titles and controls stay inside the frame as you zoom. Panning reveals the full border without waiting for you to release the mouse.

## Preview 52 · Group cards on the canvas and in the sidebar

### New features

- Select cards and press Ctrl+G on Windows or Command+G on Mac to create a group. Choose a name, icon and color.
- Collapse a group into a stack, focus on its cards or open them together in Float. Sidebar folders can fold independently.

### Improvements

- Drag cards into a group or back onto a flow. Move a whole group between flows and undo the move.

### Bug fixes

- Update notices stay in place when the sidebar refreshes.

## Preview 51.1 · Finer canvas zoom and clearer note history

### Improvements

- Choose a mouse wheel zoom speed in Settings → Canvas. The new default halves the zoom change per click. Existing choices stay in place.
- Compare note versions word by word. Red highlights show removed text and green highlights show additions.

### Bug fixes

- Canvas dropdowns now match the other settings controls and only highlight when you point at the control or focus it.

## Preview 51 · Move and organize cards on the canvas

### New features

- Rename web cards or delete a selection of pages, notes and files together.
- Adjust the mouse wheel zoom step under Settings → Canvas.

### Improvements

- Drag a selection from anywhere inside a selected web page, including the page content.
- Find Preview and History beside the autosave message in the note editor.
- New Float windows start at most 1,600 pixels wide.

### Bug fixes

- Scroll inside a note in Float, see its chosen icon and switch between the note and its canvas.

## Preview 50 · Revisit earlier versions of a note

### New features

- Compare local versions with your draft, restore a version or save a separate copy.
- Hide the preview while writing.

### Bug fixes

- Turn selected lines into a list without losing text, and undo formatting changes.
- Pan across note cards without selecting text.

## Preview 49.3 · A clearer view of your Cloud server

### New features

- Check your server version, storage and backup readiness in Server maintenance.
- Save a diagnostics report to help troubleshoot a self-hosted server.

### Improvements

- Review signed server updates from GitHub before approving an installation.

## Preview 49.2 · Guided server updates

### New features

- Review an available update and confirm the server you want to upgrade.

### Improvements

- Kivo Cloud checks for a recent backup and attempts to restore the previous version if the new server fails its health checks.

## Preview 49.1 · Scheduled backups and recovery

### New features

- Schedule backups for a self-hosted Kivo Cloud server and choose how many copies to keep.

### Improvements

- Check the latest backup and open the recovery guide from Server administration.

## Preview 49.0 · Set up your own Kivo Cloud

### New features

- Connect to a new server, create its owner account and set up your encrypted vault from Sync settings.

### Improvements

- Review the data you want to merge and verify your recovery key.

## Preview 48.9 · See who’s signed in

### New features

- See new sign-ins and sign out another device from your Cloud account.

### Improvements

- A signed-out device lets you know when it needs you to sign in again.

## Preview 48.8 · Two-factor authentication

### New features

- Protect your Cloud account with an authenticator app and save recovery codes for when your phone is unavailable.

## Preview 47 · Live pages in Kivo Float

### New features

- Move a live web page into Float and return it to your browser without losing your reading position.
- Open a flow above another app, switch between Page and Canvas, or roll up the window to its title bar.
