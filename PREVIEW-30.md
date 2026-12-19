# Kivo Preview 30 — Canvas files

Windows version 0.1.0.30. This unsigned preview has no automatic security updates.

## Try it

1. Zoom out on the canvas. Drop one or more files onto open canvas space, right-click for **Add image** or **Add file**, or use **Files → + Add** in the sidebar. With the pointer over open canvas space below 100% zoom, Ctrl+V imports an image from the clipboard.
2. Double-click a file to preview it. Use **Save a copy** to export the original. Right-click an image or video and choose **Hide frame** to hide the filename bar and outline. Drag the media itself, resize from the lower right, and right-click again to **Show frame**. A selected item still has a selection outline.
3. Drag a webpage image onto open canvas space in the same window, or right-click it and choose **Save image to canvas**. Both capture the displayed image as a PNG and link it to the webpage. Use **Attach file** in a web card menu to link a local file. The paperclip in the page header lists linked notes and files.
4. Use **Connections** in the file menu to link a card, file or note. A web card’s connection handle can also be dragged to a file. In a note, type **/embed** or **/link a file** and choose a file. The file viewer lists incoming backlinks.
5. **Move to Trash** sends a note or file to the workspace’s **Trash** sidebar tab. Restore it to bring its connections back. **Empty Trash** deletes eligible items only in this workspace. Items referenced by active notes or files are protected.
6. Press Play on a video or GIF to play it on the canvas. Hover for controls. Small cards show the controls below the media, or above it near the bottom of the window. Videos have seek, mute, volume and loop controls. Animated GIFs follow their own repeat settings and have pause, resume and restart controls. Opening Flows pauses canvas playback. **Open preview** still opens the larger viewer.

## Storage and recovery

Under **Settings → Backups**, choose **Export encrypted backup**, enter and confirm a password, and then choose a save location. Keep the password somewhere safe. To import, choose the backup file first and enter its password in Kivo.

Kivo copies each imported file into the current regular profile under `kivo-files`. Changes to the source do not update the copy. Identical files share one original by SHA-256 digest, with separate card IDs, links and positions. The limit is 128 MiB per file. Preview generation depends on Firefox format support. Other documents have an icon and size and can be saved to disk to open externally.

**Settings → Backups → Trash** controls retention across workspaces. Choose 7, 30 (default), or 90 days, or disable automatic deletion. Expiration runs at startup, hourly and when you change retention. Previously archived items start their timer on first use. A recovered backup gets a fresh retention period.

Local snapshots refer to the managed originals. A shared file remains on disk until the last item and snapshot using it are gone. Keep the files directory with the profile. Local copies and thumbnails are unencrypted. **Settings → Backups** shows disk use. Portable encrypted exports include one copy per unique file, including removed files. Use Preview 30 or later to open exports containing attachments. Recovery creates separate local workspaces. A large export can take time because each file is encrypted separately.

Files are local only. Cloud sync and file import in private windows are outside this preview.
