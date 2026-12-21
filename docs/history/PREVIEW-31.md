# Kivo Preview 31 — folder sync lab

Use disposable data for this preview. The two shortcuts in **Sync Lab** use separate persistent profiles under `%LOCALAPPDATA%\Kivo\Preview31-Lab`. Neither shortcut uses your everyday profile.

1. Start **Desktop**. Rename Home to Desktop and create a note. In **Kivo Settings → Sync**, choose the empty **Sync Lab\Shared** folder. Set a unique passphrase of at least 12 characters and confirm the merge.
2. Start **Laptop**. Rename Home to Laptop and choose the same folder. Unlock with the same passphrase and review the merge. Existing workspaces are kept separately, even when their names match.
3. Select Desktop in both windows. Move a card, change the note and drop a small image on the canvas. Wait about ten seconds or use **Sync now**. Check that the other profile sees the edits while keeping its own zoom and selection.
4. Choose **Pause and lock** on Laptop. Edit the same note on both sides, sync Desktop, then unlock Laptop. Check for a conflict copy with the other edit.
5. Open a test page on Desktop and close its card on Laptop. When Desktop asks for review in Sync settings, keep the local version and check that Laptop gets the card back.

## What to expect

The merge dialog labels workspaces **This profile** or **From folder**. Workspaces with identical names keep their own IDs and contents. Choose the imported workspace in the switcher after joining.

For a freeform workspace already connected before the layout update, unlock the profile with your preferred layout first, at its usual window size. Wait for a successful sync before unlocking the other profile. This establishes the reference dimensions for automatically sized cards. A maximized card still fits the local window.

Unlock sync again after restarting or closing the window that owns sync. There is no passphrase reset in this preview. Disconnecting leaves local workspaces and the shared folder intact.

The folder contains encrypted records and attachment copies. File sizes and update times remain visible. Each local browser profile still holds ordinary local data. Keep the sync folder separate from profiles and backups.

This first version copies attachments in full. Permanently deleting an item does not purge its encrypted attachment from the shared folder yet. Use a dedicated folder, avoid sensitive data and keep independent backups. Device pairing, revocation, WebDAV, hosted storage, bookmarks and extensions are outside this preview.
