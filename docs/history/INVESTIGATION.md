# Card Browser feasibility study

17 December 2026 · Working name · Research only

## What survives

The [download page](https://stackbrowser.com/download) links Stack Next SE 4.9.13-beta.1 for Windows x64. A HEAD request returned 200, 123,810,344 bytes, last modified 10 October 2024. This establishes availability only. No executable was fetched or launched. No public application source repository or definitive shutdown announcement surfaced. The [linked terms](https://stackbrowser.notion.site/Terms-Privacy-4c1dba326371411b81ca797290baab73) could not be verified.

[A Stack engineer's account](https://www.ika.im/posts/tech-behind-stack-browser) describes the 2023 Electron BrowserView architecture, including separate views for overlays. It does not establish the exact 2024 package contents. [Electron ASAR archives](https://www.electronjs.org/docs/latest/tutorial/asar-archives) may contain bundled JavaScript. Even a readable bundle would leave gaps in source history, tests, services and release tooling. For actual continuation, seek source and a license from the rights holder. For an independent implementation, document behavior from public demonstrations and use original code and artwork.

## Behavior to reproduce independently

Sampled visuals from three official clips. The first two are illustrations. Timing is approximate.

| Evidence | Observation | Proposed acceptance check |
| --- | --- | --- |
| [Cards](https://stackbrowser.com/assets/product/videos/cards.mp4) 0–9 s | Plus and Cmd+T add neighbors. Cmd+W brings the previous card back into view. | Open three cards, close the third, return to the second with its scroll and form state intact. |
| [Fly Mode](https://stackbrowser.com/assets/product/videos/fly-mode.mp4) 2–14 s | Zoom out to rows of unequal length. WASD changes the highlighted card while neighbors dim. | Move vertically to the nearest horizontal center, then zoom back into the selection. Test cancellation and typing in forms. The selection rule is a proposal. |
| [Download demo](https://stackbrowser.com/assets/product/videos/stack-extensions.mp4) 1m18s, 3m29s | An extension menu lists 1Password, Grammarly, MetaMask and others with install and manage actions. A search overlay includes cards and extension commands. | Open a popup above the correct card, switch profiles, verify isolation and ensure commands target the focused page. A menu entry alone proves no end-to-end compatibility. |

## Architecture decision experiment

Assume Windows first. Use a native Rust shell with GPU rendering. Keep profile identity separate from layout so two adjacent cards can share a login or use isolated stores. Save flow order, widths, profile references and focus locally. Keep visible cards live and use cached previews during overview. Test memory reclamation without unloading active calls, audio or unsaved forms.

1. Compare windowed Chromium Embedded Framework via [cef-rs](https://github.com/tauri-apps/cef-rs) with off-screen accelerated rendering. No Tauri application required. Test overlapping menus, mixed DPI, IME, drag, keyboard focus and GPU texture transfer. Measure frame time at 60 Hz against a 16.7 ms budget, memory at 3 and 30 cards, and resume latency.
2. Test extensions immediately. [CEF maintainers](https://github.com/chromiumembedded/cef/issues/3859) distinguish request-level behavior from Chrome toolbar UI in Alloy. Compare both modes using a content script, toolbar popup, background worker and password manager. Test installation, updates, permissions, native messaging, card-to-tab mapping and removal separately. Use disposable profiles and test credentials.
3. If everyday extensions fail and broad Chrome compatibility is essential, evaluate a Chromium fork before investing in custom rendering. Budget for upstream security updates and browser UI integration. If Firefox add-ons take priority, evaluate a Firefox fork. [GeckoView targets Android](https://firefox-source-docs.mozilla.org/mobile/android/geckoview/contributor/junit.html) and [WebExtension APIs differ](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/Chrome_incompatibilities). For Windows-only scope, [WebView2](https://learn.microsoft.com/en-us/microsoft-edge/webview2/reference/win32/icorewebview2profile7) offers folder-based extension loading. Other operating systems would require separate validation.
4. Before daily use, verify sandboxing, signed updates, engine patch turnaround, crash recovery, permission prompts, downloads, accessibility and authentication. Keep sync and collaboration out of the first test. [Stack](https://stackbrowser.com/) labels multiplayer as forthcoming.
