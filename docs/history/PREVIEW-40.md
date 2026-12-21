# Preview 40 · Kivo Float

Use **Ctrl+Alt+K** while Kivo is running on Windows, or click the floating window icon next to New card. The address bar starts focused. Search or paste an address, then press Enter. Drag the Float label to move the window and drag its edges to resize it.

- Right-click a web link and choose **Open link in Kivo Float**. Each Kivo window has one temporary Float. Another link reuses it in the same container. Switching containers opens a replacement.
- Choose **Keep** to move the live page into the current flow in the original window. The page keeps its current container.
- Press **Esc** or **Ctrl+W**, or click **×**, to dismiss Float. Escape dismisses address suggestions first. An unkept page is excluded from workspace restore. Regular browsing history and cookies still apply.
- Press the shortcut again to bring Float forward and select the address, or dismiss it if already focused.

## Windows shortcut

In **Settings → Shortcuts**, switch the global shortcut on or off. The first regular profile to register it owns it. To switch profiles, turn it off there and enable it in the other profile. If a different app owns it, the toolbar and link menu still work. Private windows can use the toolbar directly.

The launcher registers one Windows hotkey while the browser runs. The helper exits with the browser. Games in exclusive fullscreen may hide other windows.

## Verification

Run `python tests/float_test.py` and `python tests/download_menu_test.py` after building. Run `python tests/float_shortcut_test.py "C:\Program Files\Kivo"` with the normal browser closed to check the packaged Windows helper in two temporary profiles. This checks registration and posts a hotkey notification directly to the test helper without typing into other applications.
