# Connecting Kivo Sync

## What travels between devices

Kivo Sync is optional. Desktop devices can use a shared folder or a self-hosted [Kivo Cloud](https://github.com/apb-hello-world/kivo-cloud) server. Each person uses one account across their devices. Someone you invite to the server gets a separate vault.

| Data | Desktop | iPhone and iPad development builds |
| --- | --- | --- |
| Workspaces, Flows, pages, notes, groups, pins and Canvas positions | Two-way sync | Two-way through Kivo Cloud, including between two mobile devices |
| Local-only workspaces | Stay on this computer | Stay on this device |
| Bookmarks, Read Later, Saved flows and Routing | **Bookmarks & Library** | **Bookmarks, Read Later, Saved Flows and Routing** |
| Browsing history | **Browsing history** | **Browsing history** |
| Device links | Send to device, Received and Continue from | Same features in Kivo Dev through Kivo Cloud |
| File cards | Encrypted attachments up to 128 MiB each, subject to the account storage limit | Two-way through Kivo Cloud with the same limit. File contents download on open. |
| Note version history | Recent versions for shared notes | Compare and restore recent versions in the note editor |
| Trash and Card History | Restore closed pages, notes and file cards. Desktop controls automatic Trash expiry. | Restore shared closed pages, notes and file cards. Review workspace activity. |
| Kivo settings | Search engine, grid snapping, automatic connections, connection visibility and following the active card | Same five preferences |
| Appearance | Default accent, Canvas and sidebar colors | Same defaults in Kivo Dev |
| Extensions | Review eligible desktop extensions before installation | Installed extensions stay on the device |
| Sign-ins and cookies | Sign in on each device | Sign in on each device |

### Settings and appearance

On desktop, open **Settings → Sync → Sync providers**. On iPhone or iPad, open **Settings → Kivo Sync → Sync on this device** after signing in. **Kivo settings** includes **Appearance** by default. Turn off Appearance on a device to keep its default colors local while continuing to share search and Canvas preferences. Workspace and Flow overrides still take priority.

Each shared workspace also carries its own Canvas background and default Flow for new cards. Changing Home leaves Work alone. Clearing an override lets that workspace use the default again. These choices travel with the workspace even when default appearance sync is off.

Kivo can fill in missing site icons for shared cards, including pins, from the encrypted vault. The receiving device can display a cached icon before opening the page. If no device has a suitable image, the card keeps its placeholder.

Google, Bing and DuckDuckGo can sync when available as built-in engines. Custom and extension-provided desktop engines stay on desktop. Touch controls, keyboard shortcuts, window sizes and external app choices do not transfer between desktop and iOS. Local-only workspaces on iOS keep their own snapping preference.

### Saved flows and Routing

In **Library → Saved flows**, choose **Save current flow**. On iPhone and iPad, you can also long-press a Flow in Cards and choose **Save flow**. Each copy holds web addresses, titles and pin visibility at the time you save it. Notes and files stay in their workspace. **Restore as new flow** creates a separate Flow in the current workspace using that workspace’s browsing container. Removing the saved copy leaves open cards alone.

In **Library → Routing**, choose **New rule**. Pick a workspace, Flow and container for incoming web links. Use **Use flow setting** to follow the destination Flow’s container. Test a link without opening it. The first enabled match wins. An exact domain matches only that host, and `*.example.org` matches subdomains such as `docs.example.org`. Add `example.org` as an additional domain to cover the main site. Desktop may show incoming links in Float first.

For a recognized service, **Include related domains** selects the suggested domains. You can also choose individual hosts or add your own domains and wildcards. All selected domains share one rule and priority. The explicit list syncs with the rule. New catalog entries never expand it automatically.

On iOS, **Open in** offers Kivo, Automatic, compatible app shortcuts for the selected domain, and a custom URL scheme. The shortcuts come from the service catalog and can appear even if the app isn't installed. Automatic asks iOS to open a Universal Link. **Test route** in the editor attempts a real handoff and keeps your draft in memory while you switch apps. Tap **Save rule** when you return. The **Test** button in the rule list only previews the destination.

App choices stay on this device. When a synced rule's related domains change, Kivo keeps the app for the same primary domain and any remaining domains you approved. Newly synced domains use the browser until you review and save the rule here. Changing the primary domain on another device clears the app choice. Older versions of Kivo can drop related domains during sync. Update those devices before adding the domains back.

For links tapped inside Kivo, turn on **Also open links tapped in Kivo**. Private browsing skips app rules. If the app is unavailable, a tapped link continues in the browser and an incoming link uses the selected Flow and container.

If a link redirects before the page loads, Kivo checks the final web address against your app rules. For example, a Google result that redirects to `www.reddit.com` can open Apollo when your Reddit rule includes that domain. You can test this by tapping the result or pasting its address into the address bar with **Also open links tapped in Kivo** enabled. The rule list's **Test** field checks only the address you enter and never contacts the site.

Kivo uses the page request already in progress. If the app can't open the destination, the page continues loading in the same card. Script navigation, downloads and embedded frames don't trigger this handoff. Kivo stops checking after eight redirects or 12 seconds.

Library sync includes saved copies, routing rules, their priority and deletions. A copy saved from a local-only workspace and rules pointing to local-only workspaces stay on the device. Containers use shared identities. Sign in separately on each device.

### File cards in Kivo Dev

In a synced workspace, choose **Library → Files → Add file card**, choose a file and tap **Add to Canvas**. You can also long-press empty Canvas space to place a file card there. Keep Kivo open while it uploads and checks the encrypted copy. If there’s an error, try again when connected or after freeing up account storage. The original in Files stays where it was.

For an image, long-press an empty spot on the Canvas and choose **Add image** to pick from Photos or Files. If you copied an image, use **Paste** in that menu. Check the preview and size, then tap **Add to Canvas**. The image syncs as a file card. Other devices download the image when you open it. Thumbnails stay in the device’s temporary preview cache.

The card appears on your other devices after sync. Tap the card on iPhone or iPad to fetch and verify its contents. Choose **Preview** to open supported formats, or **Save to Photos** for compatible pictures and videos. Choose **Share or save to Files** to keep a copy offline. Closing the file sheet discards the temporary copy. Desktop keeps its existing automatic download behavior.

Deleting a shared file card moves it to synced Trash. Restoring the card keeps the same file and downloads its contents only when opened on mobile.

### Recovery in Kivo Dev

Open **Library → Trash**. Notes, Files, Media and Trash start in **All Workspaces**. Use the workspace filter to narrow the list. The page menu’s **Card History** opens Trash too. Use **Restore** beside a note, file or closed page. The Activity section shows shared workspace changes for reference. Closed shared pages return to their original browsing container when available. Sign-ins and unsaved forms stay on the original device.

Tap the trash icon beside a note or file to delete it permanently, or use **Empty Trash** for that workspace. Confirming removes shared items and their note versions on synced devices. Finish syncing a newly deleted shared item to Trash first. A link from a live note protects the linked item from permanent deletion. Remove the link before deleting it. If another device has restored or changed an item since the confirmation, Kivo skips the stale deletion. Desktop’s Trash retention setting still applies. Existing backups can retain earlier copies.

In the note editor, tap the **Note history** clock. Pick a version to compare it with the current draft. **Restore version** saves the current draft before replacing the title and text. The restored note keeps its identity and position. Each device keeps up to 30 versions per note subject to size limits, with up to 8 MiB of versions shared per device. Private notes have no saved history.

**Recently Removed** holds local workspace copies. File cards in a recovered workspace are references. Save important files separately before deleting the workspace. Downloading a recovered file requires the original account and a copy still available on the server.

### Using Kivo Dev on iPhone and iPad

These instructions cover development builds after TestFlight 0.1 (1). Mark any workspace you want to exclude **Local only** before signing in. Open **Settings → Kivo Sync** and connect to your server. Leave **Remember this device** on for automatic sync. Turning it off gives you a one-time preview. Finish two-factor authentication if prompted and unlock the vault. Choose **Sync all workspaces** if asked. Opening a backup in Files is a separate preview and recovery path.

Try moving a card, then open Kivo on the second device and check the same workspace. Allow time for both devices to reach the server. You can leave the desktop app closed when testing between two mobile devices.

### Send a link or continue browsing

Connect your devices to the same vault and let each one sync. In Kivo Dev, use **Settings → Kivo Sync → Device name** to distinguish your phone and tablet. Use a regular synced workspace. Private and local-only workspaces don't offer device links on iOS.

- **Send to device** sends a link to one device or all other devices. On iOS, use the page's **…** menu, long-press a sidebar card or a webpage link, or open a saved item's menu in the Library. On the Canvas, long-press a web card and choose **Devices**. On desktop, right-click the sidebar entry or the web card's header on the Canvas. If the list is empty, select **Open Sync settings** to check your connection.
- In **Library → Received**, choose **Preview on this device** to open a temporary card on desktop, iPhone or iPad. Its dashed border marks it in the sidebar and on the Canvas. Switch pages and come back to it as usual. Choose **Keep** or **Keep card** to add it to the workspace and allow it to sync. Closing the card leaves the received link in your inbox. The temporary card uses the matching card’s container when available. Websites can still see your activity and update cookies.
- Choose **Open existing card** to go to the matching shared card, or **Open as new synced card** on iOS to add a separate card across devices. On desktop that second choice is **Open as new card**. The existing card opens the sent address if it has changed. If Kivo detects active work there, use a new card.
- A received link stays in the inbox until you dismiss it or it falls off the list. Links wait up to 30 days for delivery. An offline device can receive them when it reconnects and syncs. Kivo shows a notice when the link arrives.
- **Continue from here** on iOS and **Continue from** on desktop show the last address visited on another device for the same shared card. Pick a device and open that address in the current card or a new one. Simply syncing leaves your open page alone. Back and Forward stacks, form text, cookies and sign-ins stay on each device.

Device links use the shared card's current address on each device independently of Library browsing history. A newly synced card may have no visit to show until you navigate on that device. Temporary sign-in links and addresses with credentials are filtered out.

When you close a web card, it closes on your other devices at the next sync, even if it's selected. If Kivo detects active work such as a form draft, media playback or a call, it keeps that page open locally. Other cards and device links continue syncing. Choose **Close here** after saving your work or **Keep everywhere** to restore the card across devices. Look in the Cards sidebar on desktop. On iOS, if you choose **Later**, open the card's **Devices** menu and select **Review closure**.

### Containers and deletion

A workspace organizes your projects. A container determines which account and site data a page uses. Two workspaces can use the same container. A Flow can override the workspace choice, and a card can override its Flow. Container assignments can travel without copying your signed-in sessions. Save unfinished forms before reopening a page in a different container.

Desktop Beta 1.5 and iOS development builds after TestFlight build 2 sync bookmarks, Read Later and browsing history by container. Desktop **No container** matches **Default** on iOS. Named containers match by a shared ID. Giving two containers the same name keeps them separate. Containers used only by local-only workspaces are excluded. A local-only workspace that uses a shared container still shares that container's Library. Use a separate container for an independent Library.

The Library opens in **All Containers**. Search across groups or select a container beside Search to narrow the results. Opening a saved page uses its original container. A bookmark belongs to the card's container, including any override on the card or its Flow. Saving the same URL in two containers creates independent bookmarks. Address bar suggestions stay scoped to the current card. Downloads are grouped locally and desktop downloads with no recorded container appear under **Unspecified**.

**Unread** filters by reading status. Use **Mark read** to take an item out of Unread. The clock adds or removes it from **Read Later** independently. **On canvas** shows bookmarks open in the current workspace in their original container.

Editing a shared container can update its name, color and icon on other devices. Desktop uses the nearest available Firefox color. A separately named local container keeps its own name.

On iPhone or iPad, open **Library → Bookmarks**, tap the bookmark’s **…** menu and choose **Edit bookmark** to change the title, tags or note. For **Default**, choose a folder or enter a new subfolder under the selected folder. Use **Folders** to filter the list. Named containers use **Collections** for organization. You can search for a bookmark by folder, collection, tag or note.

Both categories start checked during setup. Change them per device under **Sync providers** on desktop or **Settings → Kivo Sync** on iOS. Firefox Sync ownership and disabled history recording can prevent desktop sync for a category. Turning a category off leaves existing copies intact. Reconnecting can share edits made while it was off. Deleting a synced bookmark or clearing history while connected also removes it from other connected devices.

Browsing history shares the latest visit per web address, separately from a card's Back and Forward list. Older iOS history without timestamps uses the import time when no other device has a dated visit. Read Later uses a bookmark with a flag, so adding a page to Read Later also saves it as a bookmark. Private browsing, cookies and sign-ins stay out of this sync.

**Delete everywhere** sends a deletion to the other devices. When another device offers **Keep local copy**, that copy stops syncing. **Remove from this device** closes its pages. Save unsent work first. Keep a [separate backup](#back-up-the-encrypted-vault) before large changes.

## Recovery keys

Your **recovery key** is the long code you saved when you set up Sync or last rotated the vault key. The code starts with `K43-`. To save another copy while Sync is unlocked, go to **Settings → Sync → Recovery key**. Keep it private. It unlocks your vault and, if you enable password recovery, can also reset your account password.

## Sign in with a Cloud account

* **Link an existing vault.** On the device authorized by the server operator, open **Settings → Sync → Cloud devices → Set up server owner**. Choose a username and a new password of at least 12 characters. Keep the original sync passphrase and recovery key. See [account setup and preview limitations](cloud-accounts.md).
* **Sign in on another device.** In **Settings → Sync**, select **Sign in to Kivo Cloud**. If already connected to the same vault, first choose **Pause and lock**. If asked for the server, enter its HTTPS address including any port, without a path. Review any proposed merge.
* **Invite another person.** As the owner, choose **Cloud devices → Invite someone**. Share the single-use link privately. It expires in 24 hours. The recipient opens it in Kivo or pastes the entire link into **Settings → Sync → Enter invitation** in a separate profile. Check the server before creating an account. Each person has an independent vault.

## Add another device to Kivo Cloud

1. On a connected device with management access, open **Settings → Sync → Cloud devices → Add device**. Name the new device and choose **Create invitation**.
2. Choose **Copy invitation** and send it privately to your other device. Click **Done**. The invitation works once and expires in 15 minutes.
3. On the new profile, open **Settings → Sync → Enter invitation**. Paste the invitation and check the server address before continuing.
4. Approve the pairing request on your connected device. Compare the codes on both screens before approving. Finish pairing on the new device and review the merge.

**Cloud devices** also shows storage use. Managers can cancel a pending invitation or revoke an ordinary device. Revoking access leaves downloaded data on that device. Use a separate account for each person.

## Choose storage

Open Settings → Sync in a disconnected profile. Use **Shared folder** for a local folder or mounted NAS share. Use **Self-hosted Kivo Cloud** for an HTTPS server. For Cloud, enter the address first. Kivo checks for a vault and offers either unlock options or **Create a new vault**. If you expected data and Kivo offers to create a vault, check the address before continuing. For a shared folder, choose **Connect another device** to join an existing vault.

## First device and manual enrollment

An administrator creates an account once and issues a different invitation for each profile. Run these commands from the server's Compose directory using the same Compose project as the service.

```sh
docker compose exec cloud python cloud.py create household
docker compose exec cloud python cloud.py invite household desktop
docker compose exec cloud python cloud.py invite household laptop
```

Deliver each invitation privately. Invitations expire after 15 minutes and work once. Enter the trusted server address and invitation in Kivo. An address such as `https://sync.example.com` uses the home vault. For another vault, use the full `https://sync.example.com/v1/vault-name` address. Use the same address on every device.

After the first device enrolls, the operator can run `docker compose exec cloud python cloud.py grant household desktop` to enable invitations from that device. Management rights apply only to that enrollment.

Server access lets the device transfer encrypted objects. To unlock an existing vault, pair with a trusted device, enter the vault passphrase or use the recovery key. Compare the pairing codes before approving. Review the merge and choose whether to include settings, Library and extensions.

## Reconnecting a profile

If enrollment succeeded but you stopped before finishing the merge, select **Self-hosted Kivo Cloud** again. Enter the same server and vault address and leave the invitation field blank to use saved device access. Choose **Use passphrase** and enter your vault passphrase. The invitation is single use.

Kivo opens **Review changes** if previously synced items differ. Compare the local and remote versions, choose which to keep, then select **Continue**. Repeat for any further differences. Canceling here leaves the workspace unchanged. In **Review Kivo Sync**, review the combined workspace and choose **Merge and sync**. Wait for **In sync** before checking extension permissions. If device access was revoked, request a new invitation instead.

## Reviewing notes

Kivo highlights the text that differs in each version. Use **Show first change** to jump to the first highlighted passage, then **Next highlight** to move through the rest. Large changes may be highlighted as a block. When the title and text match, check the card details, including position and flow, before choosing which version to keep. **Keep both** leaves two independent notes. **Merge** lets you edit a combined draft before saving.

### Note history

Preview 53 includes earlier saved versions of synced notes in the encrypted vault, including versions already on this device. Text removed from a draft may still be in its history. Local-only workspaces and file cards are excluded.

Open History in the note editor to compare or restore a version. Receiving history alone leaves the current draft unchanged. Each device retains up to 30 versions per note, subject to the local size limit. Each device shares up to 8 MiB of history across notes, prioritizing recent versions within each note. Large histories may only partially transfer. Use Preview 53 or later on both devices.

## Local credentials

Kivo protects the local server credential using the operating system key store. **Remember this device** separately enables automatic vault unlock using Windows credential storage or macOS Keychain. **Pause and lock** stops Sync and stays paused across restarts. **Forget saved key** turns off automatic unlock and leaves an active session running. To stop Sync now and require an unlock next time, use both controls.

A manager can revoke ordinary devices in **Cloud devices**. Ask the server operator to revoke a manager. To restore access, issue another invitation and choose **Renew device access**. A legacy pilot uses its full vault URL with the invitation left blank.

## Copy and switch

1. Back up the original vault and keep the recovery key separately. Finish syncing every device, then pause all except the source. Avoid editing until migration finishes.
2. On the unlocked source, choose **Copy to Kivo Cloud** or **Copy to another server**. Choose a fresh destination and use the source device's invitation.
3. Confirm the destination. Kivo copies the current generation and checks each encrypted object before publishing the vault header and switching this profile. The original stays in place. Historical generations and pairing requests stay behind.
4. Wait for **In sync**. On another device still pointing to the old location, disconnect storage before joining the new location. Use its own invitation, pair, and review the merge. Do not copy the vault a second time.
5. Check a note and a file in both directions. Keep the previous vault offline as a snapshot. After a failed transfer, check which location is selected and retry with an empty destination. Never resume two independent copies as one live vault.

## Back up the encrypted vault

On one computer that regularly runs Kivo, open **Settings → Backups → Set up daily backups** while sync is unlocked. Choose a private folder on another disk or a mounted network share, outside the live sync folder. Keep your recovery key separately.

- Kivo immediately attempts a full backup. Subsequent copies run after a successful background sync when the last backup is at least 24 hours old or the vault key has changed. A sleeping or locked client catches up when it resumes syncing. The server has no scheduled job.
- Each `.kivovault` contains the active vault header, encrypted replicas and encrypted attachments. It excludes old key generations, pending pairings, Cloud credentials and server account configuration. A Cloud backup downloads a full copy, so plan for transfer time and enough free space for one extra copy.
- **Daily copies to keep** defaults to seven. Choose 1–30. Manual backups count toward this total and reset the timer. After verifying the new copy, Kivo removes older managed copies for this profile and vault. Switching folders or stopping daily backups leaves existing files in place.
- If a backup fails, check the folder and free space. Kivo retries after an hour of elapsed time when syncing. **Back up sync vault now** retries immediately. A backup failure alone does not pause sync.

### Recover into a separate folder

1. Open **Settings → Backups → Restore vault to a new folder**. Select the desired `.kivovault` by modification date.
2. Enter the passphrase or recovery key that was valid when this copy was made. After rotating keys, retain older keys privately as long as you need older copies.
3. Choose a private destination. Kivo creates a separate `Kivo-restored-…` directory. The original sync connection stays in place.
4. In a fresh profile, choose **Settings → Sync → Shared folder → Connect another device** and select that directory. Unlock and verify your data before making changes. Keep recovered and active vaults separate. To move recovered data to Cloud, use a fresh empty destination.

### Choose an export

**Export encrypted backup** creates a password-protected `.kivo` profile backup for importing into Kivo. **Export readable data** creates an unencrypted directory for use outside Kivo. It contains `kivo.json` and one binary file per unique attachment. Use `attachmentFiles` to map each attachment hash to a filename.

For a `.kivo` backup, the workspace data and Library together can use up to 128 MiB. Each attachment can use another 128 MiB. Restoring a backup with several attachments can take longer because Kivo checks every file before saving any of them. Keep the backup available until the restore finishes. Recovered workspaces stay local. If you also restore Library items, your bookmark sync settings apply to those copies.

The readable export reflects the current Kivo profile, including local workspaces, page addresses, notes, Trash, Library items and portable settings. Sync first if you want recent changes from another device. It is not a full Firefox profile or server account dump. It excludes stored logins, cookies and device credentials, but URLs and note contents can still contain sensitive information.
