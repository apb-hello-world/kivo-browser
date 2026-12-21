# Preview 39 — Send to device

Connect two Preview 39 profiles to the same encrypted sync folder and unlock them. Under Settings → Sync, give each profile a recognizable name. A device here means a browser profile, so two profiles on one PC can test the whole workflow.

1. Choose **Send test link** beside another profile. On the receiving profile, look above New card in the Cards sidebar. Click the notification body or Open to visit the page. The inbox icon opens Received. You can also save the link for later or dismiss the notification.
2. Open **Library → Received**. Dismissing a notification leaves its link here. You can open it, bookmark it, save it for later, add it to a flow, or remove it from the inbox.
3. Right-click a web card or a webpage link, or open a bookmark's menu, and choose the device. With three or more profiles, you can also send to **All other devices**. Only eligible HTTP and HTTPS addresses are offered. Check the address before sending.
4. Try closing the receiving profile before sending. Reopen and unlock it to collect pending links. The sender needs to complete a sync to publish the link. Uncollected links expire after 30 days. Each sender can queue up to 200 deliveries, counting each recipient separately.

## Timing and device controls

Kivo groups rapid edits for about three seconds, with a five-second limit before requesting a pass. A send requests an earlier pass. Window activation, wake and network changes request another check. On Windows, Kivo also watches sync folders on fixed local drives. The ten-second check remains available on all platforms. External folder replication, offline devices, conflicts and retries can delay delivery.

Active profiles report their sync time about every five minutes. Last seen uses the profile file's modification time. Neither timestamp guarantees the device is online.

**Forget** hides a peer locally, stops incoming links from it and drops pending sends to it. **Show forgotten devices** restores hidden peers. Forgetting a peer does not revoke access to the shared vault. **Forget saved key** disables automatic unlock on this profile.

## Downloads and page menus

Mouse Back and Forward and Alt+Left and Alt+Right navigate Library sections and collections. Open Downloads from a sidebar notification and press Back to return to the same card. Press Forward to revisit Downloads. Another Back from Cards resumes the website's own history. Switching cards starts a fresh Library navigation history.

On a completed download, **Remove from list** leaves the file alone. **Delete file…** shows the path and permanently deletes the local file after confirmation. Check **Also remove from Downloads** to forget it at the same time. Otherwise **Download again** uses the saved web address and normal download settings. Records rely on Gecko's download history, so clearing history can remove them. Temporary links can expire.

In regular Kivo windows, Ctrl+J opens Library → Downloads. The Cards sidebar keeps completed transfers until dismissed or removed from the list. An insecure download offers Remove file and, when permitted, Allow download. Other safety verdicts can require additional review. Private browsing, repeated-download protection and file picker dialogs retain their native handling. Hover over a timed notification or focus its controls to pause the countdown.

Right-click a webpage link to open it in Peek or a Kivo split card. Container selection still uses Gecko's container identities. Peek replaces the link mini window. The separate experimental page-section mini window is hidden.

## Storage

The shared folder carries links and receipts inside encrypted profile files. All participants with the vault key can read the shared data, even for a targeted send. Received links never open automatically. The local queue, inbox and delivery records live in the browser profile in `kivo-handoff.json`, separate for each vault and device. Removing a link from Received removes the local inbox entry. It does not delete any card or bookmark created from it.

Run `python tests/handoff_test.py` after a Windows build to exercise delivery with disposable profiles and a temporary folder.

## Shared Undo

Remove a completed download from the list, remove a bookmark or collection, or move a note or file to Trash. Undo appears at the bottom center of the window for eight seconds. Hover over it or focus a button to pause the countdown. Each additional removal of the same kind joins that batch and resets its timer. Different kinds have separate prompts.

Undo restores download records without fetching the file. Permanent file deletion, discarding partial transfers and emptying Trash have no Undo. If an item has changed or cannot be restored, Review lists the skipped items. Closing the window ends its Undo session.

Run `python tests/undo_test.py` to test batch restoration, timers, restart persistence and skipped items with disposable data.
