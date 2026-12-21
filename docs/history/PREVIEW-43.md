# Preview 43.1 · Trusted devices and recovery

Use disposable profiles and a separate test folder for the first rotation. Keep an independent backup. The new pairing and rotation workflow is a development preview pending independent security review.

## Test the workflow

1. In Settings → Sync on the first profile, choose **Create a new vault** and select an empty shared folder. To join an existing vault, choose **Connect another device** and either **Use passphrase** or follow step 3. If you already saved the vault’s recovery key, skip step 2.
2. Save the complete K43 key privately. The optional printable text file is unencrypted. Choose a new filename outside the synced folder. Select **Verify saved copy** and re-enter the key. The key cannot restore missing files, so back up the encrypted folder too.
3. On a new profile choose **Connect another device → Pair with device** and select the same folder. To retest on an already connected profile, use **Pause and lock → Pair with device**. On the unlocked profile click **Approve device** and enter the eight-character code from your other screen. For two profiles on one computer you can also use **Copy full code**. Compare all six groups on both screens before choosing **Match and approve**. Cancel if any group differs. The request expires in ten minutes. Choose **Finish pairing** on the joining profile and review the merge.
4. To test recovery separately, choose **Recover access** on a fresh profile or **Recover with key** on a locked profile. Select the folder if prompted and enter the saved key. Check notes, files and cards. A fresh profile can recover with all other profiles offline.
5. To test removal, let every profile finish syncing and pause the others. On one profile select **Remove access** next to a peer. Enter a unique new passphrase, then save and verify the replacement key. Test that the old passphrase and old key fail. Reauthorize only the devices you trust. Use **Rotate key** without selecting a peer to do the same reset after losing a secret.

## Scope and limits

- Profiles are identified from their encrypted replica records. Names and last-seen times are informational. A person with a current secret can join. **Forget** only hides a profile locally. **Remove access** changes the shared key for everyone. All other devices must unlock again, including remembered devices.
- A new profile generates a temporary RSA-OAEP key pair. The code identifies its public request. The approving profile checks the code and vault, then encrypts the current key to that public key. The private key stays in the pairing window. Requests and responses are removed on a best-effort basis. Recovery keys are full-access secrets for the corresponding generation.
- Rotation writes and checks a new encrypted generation alongside the old files before switching the vault header. Allow space for another copy. All profiles need Preview 43 or later after rotation. Previous generations and interrupted copies are retained. Do not manually combine folders.
- Remove compromised devices from the storage provider as well. Old keys can still read previous copies. A shared folder cannot guarantee instantaneous revocation across offline or independently replicated folders. Never rotate concurrently. Wait until the new generation reaches every location before resuming edits. A profile that has seen a newer generation rejects older headers. A fresh profile has no independent record of the latest generation.
- Run `python tests/sync_trust_test.py` after a fast build. Set `KIVO_TEST_STAGE` to the path from `dist/stage.txt` to test the packaged runtime.
