# Preview 34 — Continue from another device

Upgrade every profile that shares the folder before resuming sync. Keep an independent backup. Connected profiles can unlock their existing folder without repeating setup. Older versions still treat a shared page address as a navigation change.

## Try it with two profiles

1. Give each profile a distinct name in Kivo Settings → Sync. Unlock both profiles and open the same synced card. Two cards with the same name in separate workspaces are still independent.
2. Visit different pages in that card. Sync the first profile, then the second, then the first again. Both pages should stay put without an address conflict.
3. Right-click the card or pin and choose **Continue from**. Select a device to open its last shared page here, or use **＋** to open it in another card in the same flow.
4. Choose **Set current page as home** to change the shared starting address. Use **Return to home page** to go there on this device. Changing home does not redirect another device. Closing a card still syncs, with review for protected work.

## Adding a third profile

The merge preview offers a one-time choice for newly imported cards. **Most recent per card** uses the latest eligible visit for each card independently. Choose a named device to prefer its pages, falling back to the latest visit and then home. **Saved home pages** skips visits. An imported page does not become a newer visit simply because the card wakes up.

The encrypted folder carries a last eligible address, title and visit time per card per device. Earlier visits may have no known time. The handoff opens a URL using the receiving profile's own sign-in state. Browser sessions, cookies and back/forward stacks stay local. Private browsing, local files, internal pages and recognized temporary authentication URLs are excluded from handoff. Other web addresses and titles can still contain sensitive information.

## Regression check

Run `python tests/sync_continuity_test.py` after building. Append `--previous PATH` with a Preview 33 staging directory to exercise migration. The test uses temporary profiles and a local HTTP server.
