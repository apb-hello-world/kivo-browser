# Preview 40 maintenance

## Concurrent note edits

With three profiles editing the same note offline, the prior build could keep two drafts and lose the third. Merging earlier edits changed the ordering of later conflicts. A copy could also reuse another writer's ID. Kivo now compares note content for ordering and uses the displaced writer's own revision for the copy ID when available. Older records without a writer retain a clock-based fallback. This prevents the reproduced loss going forward. It cannot recreate drafts already missing from all replicas. Update every participating profile before testing.

- Run `node tests/sync_merge_test.cjs` to exercise merge order with three and four writers. The previous implementation failed 827 of 2,412 simulated schedules. The new one passed all schedules. This is a regression matrix, not an estimate of real-world failure rates.
- Run `python tests/sync_stress_test.py` with a built runtime. Three disposable profiles share an encrypted test folder. The test checks duplicate attachments, reconnecting after offline edits, recovery after restoring damaged fixture files, and all 18 drafts across six three-way conflicts.
- For a manual check, pause sync on three updated test profiles, give the same existing note a different body on each, reconnect, and sync twice. Expect the same original and two conflict copies everywhere.

## Performance and integrity

Plain JSON comparisons avoid sorting and serializing the entire record on each equality check. On the same Windows machine, six manual passes over the synthetic workload (300 notes and two identical 2 MiB attachments) had a median of 71 ms before and 47 ms after installation. These are local samples. They exclude remote transport, and do not measure overall browser speed.

Automatic sync rechecks cached replicas and attachments on the first pass and at five-minute intervals. Manual sync rechecks immediately. This adds periodic disk reads for large libraries. Backup restore checks archive structure and attachment boundaries before proceeding. Truncated fixture files were rejected. This was a focused defensive review of local storage and recovery.

## UI and verification

Shared checkboxes standardize sizing and focus handling. Backup and Sync use the same password dialog logic, including clearing the fields on close. The device test now targets the current Forget saved key label.

26 targeted browser suites passed across the maintenance run. Windows installation verification covered 8,494 files, startup, upgrade and restart with 19 restored cards, Float Keep and dismiss, shortcut registration and handoff, and the three-profile test. All browser runs used disposable profiles. Physical desktop switching with SlideSpace remains a separate manual test.
