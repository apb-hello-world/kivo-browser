# Kivo Cloud accounts

## Preview 49.3

Open **Settings → Sync → Server administration → Server maintenance** on an updated server to check its version, sync protocol, database size, device count and backup readiness. Check the host and port even when a server name is displayed. The 15-minute backup check is for upgrades only. It does not change the schedule.

**Save diagnostics** creates a new JSON file with version, counts, storage figures, backup status and check results. It omits server and account names, addresses, device identifiers, secrets and vault content. Review the report before sharing it.

The [Cloud host updater](https://github.com/apb-hello-world/kivo-cloud#discover-signed-images-in-493) can check public GitHub releases directly. No workstation or GitHub login is required. Drafts are excluded.

Once the host has verified a signed patch, the owner can select **Review update**, check the server address, version and changes, then choose **Continue** and confirm with the administrator password and any required second factor. Kivo requests a fresh verified backup before switching versions. Allow a few minutes for the host to pick up the request and restart both services. Reopen **Server maintenance** to check the result if disconnected.

If the replacement fails its health checks, the host attempts to restart the prior images with the same data. Check the reported version before retrying. If the server stays offline, ask the host operator to review the runner log. This workflow supports compatible patches without database migrations.

## Preview 49.1

**Encrypted server backups** shows worker health and retained copies. The owner can request a backup or change the schedule. Keep the server backup key outside the server and separate from the archives. This key is different from each user's vault recovery key. See **Recovery guide** and the server installation instructions for a restore into a fresh directory.

## Preview 48.9

Under **Settings → Sync**, open **Cloud devices** for signed-in sessions, their reported platform and approximate last activity. A platform appears after the updated client checks in. Sign out one session to require a fresh login there. This leaves local files in place.

**Security activity** lists up to 50 recent account events since the server upgrade. A sidebar alert links to activity from other devices. The first connection establishes a baseline. While unlocked, Kivo checks roughly every 30 seconds. **Account and security** shows recovery readiness and remaining codes.

**Server administration** reports disk space, version compatibility and the latest local database snapshot. **Storage and access** reports this profile’s separate vault backup. A local database snapshot excludes the authenticator encryption key and shares the server disk. Keep separate off-host backups of the database and the key.

## Preview 48.8

Update all clients and the server first. In **Settings → Sync → Account and security**, choose **Set up two-factor authentication**. Confirm your account password, scan the QR code or enter the setup key in an authenticator app, then enter its six-digit code. Confirmation signs out other devices and cancels outstanding device invitations. On those devices, choose **Settings → Sync → Sign in to Kivo Cloud** and use your password and a fresh code. Keep storage connected. You don’t need another invitation.

Save all ten recovery codes somewhere private, separate from your authenticator. Each replaces the authenticator once. **Replace recovery codes** invalidates the entire previous set. If you lose your phone, use one code to sign in and a different code to turn off two-factor authentication before setting up a new phone.

Your **Sync recovery key** unlocks your vault. If you previously enabled password recovery, it can also reset your account password. With two-factor authentication enabled, a password reset still requires the authenticator or one unused recovery code. Keep both forms of recovery available.

## Preview 48.7

Upgrade the Cloud service before testing with a matching desktop client. Back up the database first. Initialization adds the account recovery and device activity tables. Older clients can sync but cannot replace a linked vault header through the ordinary storage API.

Under **Settings → Sync → Account and security**, sign in to manage your username, password and devices. Last activity is approximate and sampled at five-minute intervals. Signing out other devices cancels pending device invitations and removes other server credentials. It leaves their downloaded copies intact. A signed-out profile can use its previous device reference for 30 days to reconnect to the same account with a fresh password login. After that, disconnect storage and sign in again.

### Server administration

Signed-in administrators can open **Settings → Sync → Server administration**. The summary reports whether the server answered, the number of accounts, and total encrypted object storage. It does not report free space on the host. Use **Refresh** to reload the list.

* **Invite someone** creates a single-use account link with an initial quota in MiB. Pending links can be revoked before they expire. An invitation creates a separate vault.
* **Manage** changes a storage limit or suspends a member. The minimum quota is current usage rounded up to a whole MiB. Suspension signs out the account and preserves its data. After reactivation, the member signs in again.
* Only the original owner can promote and demote other administrators or manage their accounts. The owner cannot be suspended or demoted. An administrator can change their own storage limit. Role, suspension, quota and invitation revocation changes require a fresh administrator password confirmation.

The administration screen does not display another account's vault contents or recovery material. Administrative roles belong to accounts. A legacy device-manager credential alone does not grant server administration.

### Before you forget your password

Save and verify your current K43 recovery key outside the browser. **Enable password recovery** is optional and requires your account password and vault access. Only enable it on a vault where everyone with the vault key is trusted to take over the account, including its administrator privileges. If a device was lost or someone else has the key, rotate it first. Password and username changes preserve your enrollment choice.

### Reset or rotate

* To reset, pause and lock sync or use an empty profile. Select **Forgot account password?**, enter your server if prompted, username and enrolled K43 key, then choose a new password. Sign in again on each device. The key stays valid until rotation. The original vault passphrase and existing backup passwords do not change.
* To rotate, back up first, pause other devices, and choose **Rotate key**. Supply a new vault passphrase and confirm your account password. Save the new K43 key. Rotation replaces the active vault header, account wrapper and enrolled recovery record in one database transaction. Earlier generations and backups still require their original keys.

Recovery uses a separate OPAQUE registration for the vault key. A successful recovery challenge permits a credential replacement only. A normal sign-in is required afterward. The server never receives the plaintext K43 key. Losing both the password and access to the enrolled key cannot be remedied by a server-side password reset.

## Preview 48.6 on Windows and macOS

Use [Connecting Kivo Sync](sync.md) for the sign-in steps. A self-hosted server operator can run `python cloud.py claim-owner ACCOUNT DEVICE` inside the server container for an existing device manager. This reserves setup for that device for 24 hours. The user completes **Set up server owner** in Kivo. Other installations can then sign in to that account. Existing device invitations remain separate from family invitations.

The desktop client and server use @serenity-kit/opaque 1.1.0. The client derives a wrapping key from the export key and wraps the vault key locally. Keep the original vault passphrase and recovery key. This preview does not update the account wrapper during vault rotation. Avoid **Rotate vault key** and **Remove access** while testing linked accounts.

## Longer-term design and release criteria

The sections below include planned features. Hosted service selection, automatic handoff from other browsers and mobile clients are still pending.

## Sign in

Choose Kivo Cloud or Self-hosted in Settings → Sync. Hosted supplies the server address. Self-hosted asks for its HTTPS origin. Both use the same client, account API and encrypted vault format. Shared folders keep working independently.

Enter the username and password once in Kivo. Show the server clearly before sending any authentication request. A fresh, empty profile should reach sync without a pairing code. If the profile has existing work, preview the merge first. Keep extension installation subject to review. Never silently replace another signed-in account.

## Invite a family member

1. An administrator creates a single-use invitation with a storage limit and shares an HTTPS link privately. Account creation stays closed by default.
2. The recipient sees the server name and **Continue in Kivo**. When Kivo handles the link directly, open the native invitation screen instead of a Float or a synced card. In another browser, offer an app handoff and a copy-and-paste fallback for systems without a registered handler.
3. In trusted Kivo UI the recipient confirms the server, chooses a username and password, and saves a recovery key. Finish registration and sign in the same profile in one operation. The first device creates an independent vault. The inviter never chooses the password or receives a device session.
4. Opening the link, including by a mail preview service, must never consume it. Consume only on successful registration. Allow cancellation and expiry. Handle interrupted registration by supporting ordinary sign-in after a committed registration.

Only a limited invitation belongs in the link. Keep it out of server request paths and queries, referrers, telemetry, synced history and crash reports. Avoid third-party content on the landing page. A fragment alone does not hide the invitation from the browser or page scripts. Treat all incoming app links as untrusted. Do not accept a login session, password or vault key supplied by a link. Confirm a new server independently before entering credentials.

Use verified HTTPS links where domain association is available. Arbitrary self-hosted domains need a fallback. Do not assume Kivo owns every host. If adding web authorization later, initiate from the receiving client and bind the short-lived authorization code to that client using PKCE, state and issuer checks. See [RFC 8252](https://www.rfc-editor.org/rfc/rfc8252) and [RFC 9700](https://www.rfc-editor.org/rfc/rfc9700).

## Accounts and devices

- Bootstrap the first administrator with a single-use proof available only to the server operator. Never promote the first public visitor.
- Assign roles to accounts. Resolve privileges server-side on each request. Each installation gets a separate revocable session. Require recent authentication for administrative actions and protect the last administrator.
- Administrators manage invitations, quotas, suspension and roles. Expose usage and counts only. Never issue another account's vault access credentials to an administrator.
- Separate device sign-out, account suspension, password change, password reset and vault recovery. A server-side reset alone cannot unlock prior encrypted data.

## Encryption and migration

Keep the password entry and vault unlock code in the installed client. A server-controlled form could capture a password also used to protect the vault. Evaluate a maintained, reviewed [OPAQUE implementation](https://www.rfc-editor.org/rfc/rfc9807) with client-only export key support across target platforms. Gate release on interoperability tests and review. Do not implement a custom password protocol.

Keep the vault key independent of the login password. Wrap it locally for account sign-in and retain separate recovery access. Password changes must preserve data. After a compromise, rotate the vault key separately. Keep session credentials and remembered vault keys in separate OS-protected storage.

For existing installations require explicit proof of server ownership for admin bootstrap, and proof of existing vault access to link the vault. Preserve the current encrypted generation, device access, recovery path and backups. Bind stored sessions to the server and immutable account ID. Verify the migrated vault on a second profile before retiring legacy enrollment. Never silently grant admin based on a device-manager permission.

## Release checks

Test fresh signup, sign-in on a second platform, expired and replayed invites, link previews, wrong-server handoffs, cancellation, profile conflicts, lost devices, password changes, recovery, role changes and rollback. Verify that another account cannot access vault contents and that no login material appears in a synced card or readable export.
