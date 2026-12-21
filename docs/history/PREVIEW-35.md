# Preview 35 — Settings, sleeping cards and extensions

Update both profiles. Keep their existing encrypted folder connections. Open the profile with your preferred settings first and let it sync before opening the other.

Under **Profiles in this folder**, edit **This profile’s name** to change the name shown to other devices in **Continue from**. Press Enter or click elsewhere to save. This leaves the profile directory and sync identity unchanged.

## Kivo settings

New profiles use **Always open** for the sidebar. An explicit Shortcut or Auto-hide preference still works. The sidebar shortcut temporarily folds it.

Under **Kivo Settings → Sync → Sync providers**, Kivo settings default to **Kivo Sync**. Select **Local only** to keep changes here. The first published value for each preference takes priority when another profile joins. Later edits sync by preference. Simultaneous edits to one preference use a deterministic tie break. Appearance and shortcut presets stored together count as one preference.

Sidebar mode and edge, frame and Flows appearance, shortcuts, Peek, snapping, connections and canvas controls travel with you. Sidebar width, window geometry, startup, sleep timers, Trash retention, snapshot counts, automatic unlock and provider choices stay local.

Small embedded raster icons can travel inside the encrypted replica. Kivo renders cached SVGs and oversized icons as 32-pixel PNGs before sharing them. A sleeping card can also use its local browsing history's favicon cache. A generic icon remains when neither profile has a usable icon. No background requests to the original website are needed.

## Extensions

1. On the source profile, change **Extensions** from **Local only** to **Kivo Sync**. Wait for sync to finish.
2. On the receiving profile choose **Kivo Sync** too. Click **Sync now** if needed. Select **Review extensions**.
3. Choose **Select all** or check individual extensions, then click **Sync selected** once. Expand any permissions summary to inspect site access. Unchecked extensions stay available for later review. Open `about:addons` to verify them and pin them in the toolbar as desired.

Kivo publishes enabled, signed profile extension IDs in the encrypted folder. Review sends missing IDs to Mozilla Add-ons and downloads available packages. Gecko checks the packages before installation. Locally disabled extensions stay disabled. Uninstalling, toolbar placement, extension settings, sign-ins and vault contents are local. A locally removed extension can be offered again. Unlisted and unavailable extensions may be skipped.

**Firefox Sync** opens the native Sync preferences. Enable Add-ons there to use that provider. While Firefox Sync has Add-ons enabled on a configured account, Kivo stops managing extension installs. Other browser categories such as bookmarks still use their existing providers.

## Testing

Run `python tests/sync_options_test.py` with a development build. Set `KIVO_1PASSWORD_XPI` and optionally `KIVO_UBLOCK_XPI` to the signed extension packages to exercise live Mozilla catalog installs in disposable profiles. The check for Firefox provider exclusion simulates configured preferences. See [Preview 34](PREVIEW-34.md) for the cross-device page tests.
