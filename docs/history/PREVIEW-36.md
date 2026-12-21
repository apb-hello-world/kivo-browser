# Preview 36 — Hybrid Library

Open **Library** next to **Cards** in a regular window. Select **Show canvas** to browse in the sidebar, then **Expand Library** to go back. Use the section picker to change tools or collections. Escape steps back to the canvas and then to Cards.

## Where new cards open

Use **+** beside a flow in Cards to expand it and open a card there. In **Settings → General → Default flow for new cards**, choose a workspace and flow together or keep **Current flow**. The choice stays on this profile and follows the flow through renames. If the destination is missing, Kivo falls back to the current selection.

The default applies to **New card**, Ctrl+T, Library page opens and external web links. A matching external routing rule takes priority. Choosing a particular flow or dropping an item onto the canvas still targets that location. Links from inside a page keep their existing behavior.

## Try it

1. Visit a web page and press **Ctrl+D**. Give it a personal note, create a collection and check **Read later**.
2. Press **Ctrl+B**. Try Grid, List and Compact. Click a bookmark to edit it, mark it read, open it or add it to a particular workspace and flow. Check multiple collections in the editor to group the same bookmark in different ways.
3. Pick a collection, filter or search, then choose **Show canvas**. Drag a bookmark onto empty space. Kivo keeps the bookmark and positions the card below any obstacles. Drop an address already in this flow to reposition its card.
4. In **Saved flows**, choose **Save current flow**. Restore creates a new flow in the active workspace with the saved web addresses and pin states. It opens the sites again. It does not reproduce page sessions, canvas geometry, notes, files or containers.
5. In **Routing**, add a domain or wildcard such as `*.example.org`. Pick a workspace, flow and container. Test the address before opening a link from another app. Rules apply in order to external HTTP(S) links opening new tabs in a running regular window. Existing tabs and website pop-ups keep their normal behavior.
6. Press **Ctrl+J** for Downloads. Pause, resume or retry where the server permits, reveal a file, or copy a finished download to the canvas. Removing a stopped transfer discards partial data. Completed originals remain on disk.
7. **Ctrl+H** shows up to 500 recent web addresses. **Media** shows supported media already added to this workspace. Notes, Files and Trash use the existing workspace controls.

## Data boundaries

Kivo reads HTTP(S) bookmarks and history from this profile's Firefox Places database and uses Gecko's public download list. Removing a bookmark changes that actual database and may propagate through Firefox Sync if enabled. Collections are independent of bookmark folders. Bookmark art uses cached thumbnails with a site initial as fallback.

Collections, tags entered here, personal notes, reading status, routing rules and saved flows are local to this profile in `kivo-library.json`. They are outside Kivo Sync and workspace backups in this preview. Cards and files added to a synced workspace follow existing sync settings. Private windows keep their existing sidebar.

Run `python tests/library_test.py` after a fast build for the disposable-profile integration test.

## Library actions update

- Use **Ctrl+click** to toggle an item, **Shift+click** for a range, or **Select** for plain-click selection. **Select all** applies to the current results. **Escape** exits selection. Bulk changes require confirmation.
- Deleting History entries removes all visits for the selected addresses. Read later lets you remove items from the queue while keeping bookmarks. Downloads only clears completed entries from the list. Trash keeps link protection.
- Right-click a card header to save or edit a bookmark or add it to a collection. Click the timed notice above **New card** to open the destination. Active downloads stay there with pause and resume controls. Some downloads will restart from the beginning if the source cannot resume.
- Folding a flow in Flows leaves its cards visible on the canvas. Closing a fitted card fits the successor. Closing a background card keeps the current view.

Run `python tests/library_actions_test.py` to exercise selection, sleeping flows, close behavior and notifications with a local test download.
