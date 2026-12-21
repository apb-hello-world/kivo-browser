# Kivo Preview 29

This Windows preview moves Kivo workspaces into a profile-local SQLite database. Cloud sync, attachment storage and network transfers are outside this release.

## Using backups

Open **Settings → Backups** in a regular window. Local snapshots use the profile's file permissions and are **unencrypted**. Kivo creates one at startup or on a save when the previous snapshot is at least an hour old. It keeps ten by default. Change the count from 1 to 100. The initial migration safety copy is separate from this rotation.

Choose **Export encrypted backup** to save a portable .kivo file. Keep the password somewhere safe. It cannot be reset. Exported records include URLs, titles, notes, layout, Kivo preferences and Card History. Treat the file as sensitive. It excludes Firefox cookies, saved passwords, extensions and logged-in sessions. A URL itself can contain private information.

Restoring adds separately named local copies. Review them before making changes. Applying imported settings is optional. To use a recovered workspace in place of your current one, open its workspace settings from the workspace switcher while the original is active. The previous workspace remains available as a local copy.

## Build and verification

Installer version 0.1.0.29 with the multi-window refresh, startup, Flows zoom and header fixes. SHA-256 `6B6A1DD2F8A21BB14FC625D43AF757F0BF30340A958E3BA7C7D566A8A6FFEAED`.

After a clean shutdown, Kivo restores one view of the shared library. Additional views go to Recently Closed Windows. Ctrl+N opens another independent view. Crash recovery retains Firefox's normal behavior.

The following checks passed in isolated profiles using the actual Windows browser runtime.

- **window_header_test.py** verified matching single-row headers and visible favorites in a second window before and after opening a card. The address field appeared on focus.
- **window_restart_test.py** checked clean restarts after opening active and unloaded views. Older unmarked windows with identical card IDs reopened as one window. Distinct legacy windows reopened separately.
- **window_render_test.py** checked the rendered sidebar rows, flow counts and canvas tiles after closing a linked child and moving and closing cards in both windows at different zoom levels without scrolling.
- **migration_test.py** upgraded a Preview 28 session after a deliberately interrupted import and failed SQLite write. Three same-name or numbered workspaces, separate tabs sharing a URL, a split, a favorite, a note link and history survived.
- **storage_test.py** exercised restart, retention, encrypted export, wrong password and tamper rejection, private-window isolation, restoration in a different profile and rollback after an injected write failure.
- **window_storage_test.py** checked Alt+scroll from Flows over two different targets in fresh windows. Only the chosen page loaded, and zooming back out displayed all three canvas tiles. It also checked independent navigation, a fresh view using the latest address, shared note and position changes and separate snapshot recovery.
- **smoke.py --spaces** and **smoke.py --recovery** exercised container and workspace behavior, Ctrl+Shift+T, canvas position and row scrolling. The row test explicitly selects Rows and targets its measured location because the default grid wraps.
- **verify_upgrade.py** opened the Backups panel in the packaged browser.

## Limits

The export tests call the same file and encryption functions used by Settings. They do not automate the native file chooser or password prompt. Firefox still manages live page sessions. Portable recovery recreates web cards from addresses, without forms, sign-ins or back/forward stacks. Unsupported address schemes open blank in reconstructed tabs. Concurrent edits to one note can leave separate drafts. SQLite stores versioned workspace data as a single document, with writes batched for 250 ms. A hard crash can lose the most recent unsaved changes. Performance with very large libraries remains unmeasured.

The installer is unsigned. This preview has no automatic security updates.
