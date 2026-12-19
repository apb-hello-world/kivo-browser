# Spatial navigation in upstream Firefox

Research note · 17 December 2026 · Card Browser is a working name

**Recommendation.** Build the first experiment entirely in privileged Firefox desktop UI code, using JavaScript modules, CSS and the existing compositor. Keep each card attached to a real Firefox tab. Let the user browse the overview without selecting any tabs until they commit. No Zen dependency, GPUI bridge, new renderer or native build changes are required for the proposed first experiment.

This supersedes the CEF recommendation in [the initial investigation](INVESTIGATION.md). The product targets Firefox add-ons only. The [Cards](https://stackbrowser.com/assets/product/videos/cards.mp4) and [Fly Mode](https://stackbrowser.com/assets/product/videos/fly-mode.mp4) clips establish the visual reference. The interaction details below are proposals. No browser was built or benchmarked.

## What upstream already does

Reviewed Mozilla revision [d1465cfe7118](https://github.com/mozilla-firefox/firefox/commit/d1465cfe71183d702a80ed5c2897b87b83e9f5ba). These are internal interfaces, so check them again when pinning a build.

| Source | Finding and consequence |
| --- | --- |
| [Window layout](https://github.com/mozilla-firefox/firefox/blob/d1465cfe71183d702a80ed5c2897b87b83e9f5ba/browser/base/content/browser-box.inc.xhtml#L29-L31) | The tabbox contains the tabpanels deck. Anchor a privileged overlay to the content area outside the deck's list of panels. Keep trusted toolbars, prompts and browser dialogs outside the animation. |
| [Showing split panels](https://github.com/mozilla-firefox/firefox/blob/d1465cfe71183d702a80ed5c2897b87b83e9f5ba/browser/components/tabbrowser/Tabbrowser.sys.mjs#L4827-L4840) | Firefox inserts the browsers, activates their document shells and passes panel IDs to the deck. Calling this for every card could wake discarded pages. |
| [Panel layout and focus](https://github.com/mozilla-firefox/firefox/blob/d1465cfe71183d702a80ed5c2897b87b83e9f5ba/toolkit/content/widgets/tabbox.js#L533-L548) and [splitter placement](https://github.com/mozilla-firefox/firefox/blob/d1465cfe71183d702a80ed5c2897b87b83e9f5ba/toolkit/content/widgets/tabbox.js#L614-L635) | The setter loops over panels, but ordering and splitter logic name the first and second. A row of ten cards cannot safely be treated as one giant Split View. |
| [AsyncTabSwitcher](https://github.com/mozilla-firefox/firefox/blob/d1465cfe71183d702a80ed5c2897b87b83e9f5ba/browser/components/tabbrowser/AsyncTabSwitcher.sys.mjs#L930-L1001) and [activation without a switcher](https://github.com/mozilla-firefox/firefox/blob/d1465cfe71183d702a80ed5c2897b87b83e9f5ba/browser/components/tabbrowser/Tabbrowser.sys.mjs#L10135-L10144) | Split View and picture-in-picture have activation exceptions. Any new live-card policy must work both during asynchronous switching and after it ends. Warming a likely destination is optional and subject to Firefox's eligibility checks. |
| [Hover previews](https://github.com/mozilla-firefox/firefox/blob/d1465cfe71183d702a80ed5c2897b87b83e9f5ba/browser/components/tabbrowser/content/tab-hover-preview.mjs#L529-L565) and [thumbnail capture](https://github.com/mozilla-firefox/firefox/blob/d1465cfe71183d702a80ed5c2897b87b83e9f5ba/toolkit/components/thumbnails/PageThumbs.sys.mjs#L475-L544) | Firefox queries content geometry and draws an asynchronous snapshot into a canvas. It can crop, fail or arrive late. The helper starts at horizontal offset zero. Check scrolled pages before assuming a seamless transition. |
| [SessionStore](https://github.com/mozilla-firefox/firefox/blob/d1465cfe71183d702a80ed5c2897b87b83e9f5ba/browser/components/sessionstore/SessionStore.sys.mjs#L5048-L5160) | String-valued tab and window metadata can carry versioned layout state alongside normal session restore. Store no preview pixels in this metadata. |

[Zen's splitter](https://github.com/zen-browser/desktop/blob/dev/src/zen/split-view/ZenViewSplitter.mjs) is useful comparative reading. It handles tab selection, workspace restoration and document activation explicitly. Those are integration tests for us. Start from Mozilla and keep the new code independent.

## What the user experiences

1. **Reading.** Ordinary wheel, trackpad, text entry and page zoom stay with the site. A shortcut or a gesture starting on browser-owned space opens the overview. Leave Alt+Left and Alt+Right available for history.
2. **Entering.** Save the selected tab, focus target and camera. Overlay its preview at the exact content bounds. Scale the scene down around that card. Fade in row labels and neighbors as the layout becomes legible. Use an immediate fallback if the current image is missing. Never block entry on thumbnail capture.
3. **Exploring.** Arrows or WASD move a highlight. Pointer selection and keyboard navigation share the same geometry. Keep the real selected tab, URL bar, extension target and DevTools attached to the original page. The overview owns focus and announces the highlighted card, flow and position. WASD is disabled in text fields and during IME composition.
4. **Committing.** Enter or a click selects the destination once through Firefox's normal selection path. Animate toward its final panel bounds while Firefox switches behind the overlay. Reconcile the selected browser and its paint state before fading to live content. Do not treat [TabSwitchDone](https://github.com/mozilla-firefox/firefox/blob/d1465cfe71183d702a80ed5c2897b87b83e9f5ba/browser/components/tabbrowser/AsyncTabSwitcher.sys.mjs#L319-L328) alone as proof of visible pixels. Already-visible, loading, crashed and discarded tabs need separate paths. Fall back to Firefox's normal loading or error display if readiness stalls. Never leave an old screenshot posing as interactive content.
5. **Cancelling.** Escape before commit returns to the original view without a tab switch. Restore focus if the target still exists. If a tab closes, a modal appears or an external selection takes over, reconcile with Firefox and invalidate pending animation callbacks. A real selection after commit wins.

## Geometry and motion

Maintain one layout in CSS pixels, independent of zoom. A card has an ID, flow, order and preferred width. Compute each row's x positions by summing preceding widths and gaps. Recompute on reorder, resize or layout change. Keep page zoom independent.

    screenPoint = viewportAnchor + scale × (worldPoint − cameraPoint)
    cameraPoint = worldPoint − (screenPoint − viewportAnchor) / scale

Use the inverse for hit testing and cursor-anchored zoom. For keyboard travel, move left or right by index. Remember the preferred x coordinate when moving vertically. Pick the nearest interval in the next nonempty row, breaking ties by center distance and stable order. Keep the original x across short rows so moving back returns to the same column. Reset it on explicit horizontal movement.

Example with an x anchor of 1,500 px

    Row A    [ A1 0–700 ] [ A2 720–1700 ]      ← start
    Row B    [ B1 0–600 ]                      ← Down
    Row C    [ C1 0–900 ] [ C2 920–1800 ]      ← Down again

Recentering the anchor on B1 would incorrectly land on C1. Preserve 1,500 and land on C2. For a normal horizontal flow, pan only enough to reveal the destination, preserving a glimpse of the adjacent card when space permits.

Animate a clipped scene wrapper with transform and opacity using the Web Animations API. Keep the highlighted border and text crisp at display scale. Start with 180–240 ms for overview transitions and 100–150 ms for a short pan. These are tuning values. Retarget from the currently displayed transform on repeated input. Never queue one animation per keypress. For direct dragging, merge pointer updates into one transform write per frame. Honor reduced motion with immediate positioning.

Avoid changing live webpage widths while moving. A real resize can trigger responsive layout and site scripts. Apply final widths at rest. Profile compositor behavior rather than assuming transforms are always accelerated. Avoid one giant rasterized canvas and permanent promotion of every tile.

## Bound the cost

- Keep layout metadata for all cards. Mount preview elements only for the viewport plus a small margin. At extreme zoom use titles, colors and favicons for tiny cards.
- Capture opportunistically while a page is available and after activity settles. Start with one capture in flight. During motion, prioritize cached images and defer expensive work. Do not wake discarded tabs to fill the grid.
- Key previews by live tab identity and document generation, never URL alone. Invalidate on navigation, identity changes, close and window teardown. Drop late results. Refresh stale same-document previews after scrolling or edits. Use labels for private windows in the initial experiment and respect preview preferences.
- A 480 × 300 RGBA image takes about 0.55 MiB. Forty cost about 22 MiB before compositor copies and temporary snapshots. Doubling both dimensions quadruples that cost. Cap actual pixel dimensions and start with a 32 MiB decoded preview budget per window plus global pressure eviction. Measure peak memory separately.
- Treat the overlay as browser UI. Keep real origin information visible, prevent clicks passing through and dismiss the overview for sensitive prompts. Never send a synthetic click into the page on selection.

## First three experiments

**1. Fly Mode over unmodified tab behavior.** Use a [Firefox frontend artifact build](https://firefox-source-docs.mozilla.org/ai-agent-tools/skills/desktop-frontend/SKILL.html) and a disposable profile. Add a pref-gated per-window controller, layout module, preview cache and overlay. Start with three uneven rows and 12 real tabs. Verify zero TabSelect events while exploring or cancelling, one on committing to a different tab, preserved form focus, and no activation of discarded tabs during exploration.

**2. Live row.** Start with two actual Firefox Split View panels and a third preview at the edge. Compare a transition from A+B to B+C with a snapshot overlay hiding the layout change. B should retain DOM state, playback and scroll. Native splits have persistent grouping semantics. Do not repeatedly create and destroy user groups on each pan. If the experiment works, implement a separate transient visible-panel list and audit activation, selection, focus order, per-panel origin labels, popup anchors, DevTools and session restore. Test three live panels only after the two-panel case works.

**3. Stress and measure.** Compare stock Firefox switching against the fork on the same machine. Run 12, 50 and 200 tabs with a mix of warm, unloaded and heavy pages. Include rapid reversal, monitor scale changes, full-screen video, screen sharing, private browsing, Ctrl+Tab, closing during capture and a docked toolbox. Add [browser-chrome tests](https://firefox-source-docs.mozilla.org/testing/browser-chrome/index.html) for state and focus. Record Firefox Profiler graphics traces, frame intervals, input-to-highlight delay, selection-to-live delay, long main-thread tasks, snapshot cost and memory after repeated cycles.

At 60 and 120 Hz the frame intervals are 16.7 and 8.3 ms respectively. Aim for a visible response within two refresh intervals on warm navigation and fewer than 1% missed frames in sustained warm pans. Report cold activation separately. If motion fails, compare placeholders, cached stills and live panels under the same trace before considering a new renderer.
