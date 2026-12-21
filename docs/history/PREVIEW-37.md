# Preview 37 — Library Sync

On both profiles, install the current build and use the existing encrypted folder. Open **Kivo settings → Sync** on the profile with your primary Library first. Unlock the folder if necessary. Under **Sync providers**, change **Bookmarks & Library** from **Local only** to **Kivo Sync**. Review the counts and select **Merge and sync**. Repeat on the second profile after the first sync completes.

Matching addresses in matching folders can share one bookmark. A checked match uses the local title and combines collection memberships, tags and personal notes. Uncheck it to keep separate copies. Different titles start unchecked. Bookmarks in different folders remain separate. A local snapshot is taken before applying the merge.

## What to try

1. Save a page in a collection, add a tag and a personal note, and select **Read later**. Save a flow too. Use **Sync now** on the sending profile and then the receiving profile, or allow a few polling cycles.
2. On the second profile rename the collection, mark the bookmark read, and move it to a different bookmark folder. Check that the changes return to the first profile.
3. Edit the same bookmark on both profiles while disconnected. Reconnect and use **Review changes**. **Keep both** preserves two independently editable bookmarks.
4. Delete a disposable bookmark. After both profiles sync and restart, check that it stays deleted. A new bookmark whose parent folder was deleted elsewhere moves to Other Bookmarks.
5. Switch one profile to **Local only**. Existing copies stay on the devices. Rejoining reconciles changes since the last sync.

## Scope and recovery

- This opt-in setting belongs to each profile. If Firefox Sync manages bookmarks, Kivo stops writing this category. **Firefox Sync** opens Firefox preferences. Kivo-specific Library details stay local in that mode.
- Kivo shares HTTP and HTTPS bookmarks without embedded credentials, parent folders, Kivo collections, tags, personal notes, reading flags and saved flows. Folder ordering, separators, Firefox-specific tags, browsing history, download activity, routing rules, thumbnail caches and media discovery are outside this preview.
- Local snapshots and encrypted exports include the supported Library items even with sync disabled. Recovery offers an additional step to add copies under **Recovered Library**. Existing bookmarks stay in place. Active bookmark sync can share the recovered copies. Choose Local only before recovery to keep them on this device.
- The sync folder stores the Library in each participating profile’s encrypted replica. Only the local checkpoint maps differing bookmark identifiers. The 64 MiB replica limit includes the Library. Update all participating profiles before enabling this feature.

Run `python tests/library_sync_test.py` for the two-profile regression test with a temporary folder.
