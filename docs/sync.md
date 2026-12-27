# Connecting Kivo Sync

## What travels between devices

Kivo Sync is optional. Desktop devices can use a shared folder or a self-hosted [Kivo Cloud](https://github.com/apb-hello-world/kivo-cloud) server. Each person uses one account across their devices. Someone you invite to the server gets a separate vault.

| Data | Desktop | iPhone and iPad development builds |
| --- | --- | --- |
| Workspaces, Flows, pages, notes, groups, pins and Canvas positions | Two-way sync | Two-way through Kivo Cloud, including between two mobile devices |
| Local-only workspaces | Stay on this computer | Stay on this device |
| Bookmarks and Library | Optional under **Bookmarks & Library** | Stay on this device |
| File cards, note revisions, settings and extensions | Desktop sync supports these, subject to sync settings and limits | Don’t rely on these transferring to mobile |
| Sign-ins and cookies | Sign in on each device | Sign in on each device |

### Using Kivo Dev on iPhone and iPad

These instructions cover development builds after TestFlight 0.1 (1). Mark any workspace you want to exclude **Local only** before signing in. Open **Settings → Kivo Sync** and connect to your server. Leave **Remember this device** on for automatic sync. Turning it off gives you a one-time preview. Finish two-factor authentication if prompted and unlock the vault. Choose **Sync all workspaces** if asked. Opening a backup in Files is a separate preview and recovery path.

Try moving a card, then open Kivo on the second device and check the same workspace. Allow time for both devices to reach the server. You can leave the desktop app closed when testing between two mobile devices.

### Containers and deletion in development builds

A workspace organizes your projects. A container determines which account and site data a page uses. Two workspaces can use the same container. A Flow can override the workspace choice, and a card can override its Flow. Container assignments can travel without copying your signed-in sessions. Save unfinished forms before reopening a page in a different container.

On desktop, existing bookmarks and history belong to **No container**. Named containers start empty and keep their bookmarks and history on the device. Only **No container** bookmarks are eligible for bookmark sync.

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
