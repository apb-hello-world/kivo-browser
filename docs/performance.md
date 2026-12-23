# Browser performance

## Recording a hitch

Press **Ctrl+Shift+F9** in the browser, or use **scripts/Launch Performance.cmd** when the browser is closed. Move the diagnostics window to the side or another monitor. Click **Record**, pan and zoom as usual, and press **Ctrl+Shift+F8** whenever a hitch stands out. Click **Stop & save**, then **Open folder**. Recordings are JSON files in `flows-profile/CardDiagnostics` for the normal launcher. Each recording stops after 10 minutes. Close the diagnostics window to stop measuring.

The monitor reads the browser display's refresh rate and plots the longest UI callback gap in each half-second. At 240 Hz the budget is 4.17 ms. Presented FPS counts Firefox compositor presentations. UI callbacks/s counts browser animation callbacks. Pan updates/s counts camera updates during a drag. These rates can differ when a page is animating, the pointer is stationary, or the mouse reports less often than the display refreshes. Gaps above 1.5 times the budget flag possible hitches. A still page can present few frames.

The file contains timestamped interaction markers (including new-card creation, flow changes in the editor, blank-card cancellation, wheel alignment, temporary maximization and zoom-out restoration) and half-second samples with frame intervals, UI callback gaps, pan update offsets, input counts and timing offsets, layout durations, panel counts, temporary pan frame counts, the number of prepared images at each event, zoom, focus, viewport dimensions and display information. All times except the start date are in milliseconds. An unavailable compositor interval sample is null. Traces contain no page content, URLs, titles, keystrokes or mouse positions. No trace is uploaded. Run `python tests/smoke.py --desktop --diagnostics` to exercise the window and verify a temporary saved trace.

## Measuring canvas motion

Run `python tests/smoke.py --desktop --perf` to measure the transition from Flows, an overview drag at 10%, two drags at 35%, then centered and aligned drags at 100%. The test checks the actual scale and whether live cards are present before and after each drag. Add `--static` for twelve plain pages served only on loopback. Use `--burst` for two 7.5-second high-rate drags with 14 tabs at a window size of 1707 by 1330. For these longer runs the Firefox compositor buffer can wrap. Use translation counts and UI gaps for comparison when no compositor samples are available. The test runs in a temporary profile. Compare runs at the same display refresh rate and window size. The mouse trajectory is automated and its input rate may differ from your hardware.

- `present95` and `presentOver33` use Firefox compositor frame intervals in milliseconds, excluding the first idle interval. A static scene may have fewer presented frames.
- `p50`, `p95`, `worst` and `over33` describe browser window animation callback intervals. Long callback gaps can delay input even when the compositor continues an animation.
- `previewMoves` counts preview canvases used for the handoff. `translations`, `styles` and `tree` count observed style and child-list mutations in the deck. `parents` groups child-list changes by the first class of the parent element, falling back to its tag. Count these separately from frames.

## Pre-beta baseline

Preview 53.3 with the quality changes, Windows x64 development build, December 22, 2026. Three fresh profiles per command, headless, 1440 by 960 window, device pixel ratio 1, twelve local static pages. Run sequentially from the repository root after building.

```sh
python tests/smoke.py --zoom-burst --static
python tests/smoke.py --perf --static
```

Each zoom run took 48 layout samples over eight out-and-back cycles. Median layout time ranged from 2.31 to 2.55 ms and the 95th percentile from 3.21 to 3.97 ms. Five distinct toolbars accounted for 40 mounts per run. The test also checks for duplicate or missing toolbar, divider and resize controls. Layout time excludes subsequent painting and presentation.

The table shows the range of the three per-run 95th percentiles for each two-second drag. The last column counts child-list changes per drag. Both 35% samples include attaching and removing eleven temporary pan frames.

| Starting view | UI callback gap (ms) | Compositor interval (ms) | Child-list changes |
| --- | ---: | ---: | ---: |
| 10% overview | 4.2 to 4.3 | 18.1 to 21.0 | 0 |
| 35% live | 4.4 to 5.3 | 20.6 to 21.0 | 22 |
| 35% repeat | 4.4 to 4.9 | 22.2 to 22.6 | 22 |
| 100% centered | 14.8 to 17.1 | 21.4 to 23.3 | 66 |
| 100% aligned | 23.1 to 25.5 | 26.2 to 26.6 | 101 |

The two 100% cases stood out. All three aligned runs recorded 99 child-list changes under browser panel containers and two in the alignment control. Centered runs recorded 66 under panel containers. The transition out of Flows also had one UI gap above 33.4 ms in every run.

These measurements are a local comparison. Repeat with `--desktop` on each platform before setting a frame budget. Check real input, mixed content and a larger workspace separately.

## Live panel changes

The original 120-pixel buffer activated adjacent rows at full zoom. [Board projection](../src/canvas/live-cards.js) now limits new panels to visible cards outside the dense, zoomed-out mode. Existing panels still have room to reverse direction. A card touching the viewport edge has zero visible area. The next move past the edge must mount that card before painting. [The drag regression](../tests/canvas_pan_test.py) checks this with the pointer still down.

Run `python tests/canvas_pan_test.py` and repeat the baseline commands. The pan test records new toolbars (`mounted`), removals (`detached`) and peak simultaneous panels (`peak`). Two animation callbacks after pointer release allow the final cleanup to enter the sample. A live panel is a mounted browser surface. Removing it from the canvas does not unload the tab.

| Windows 100% drag | Peak panels before / after | Child-list changes before / after | Headless UI gap p95 after |
| --- | ---: | ---: | ---: |
| Centered | 9 / 6 | 66 / 33 | 13.1 to 15.0 ms |
| Aligned | 12 / 8 | 101 / 57 | 24.6 to 25.3 ms |

The panel peaks before the change come from one instrumented replay. The three post-change runs consistently reduced mounts. Aligned callback timing still overlaps the original range. Two Windows desktop runs with `--desktop --perf --static` measured 4.3 ms p95 callback gaps for both 100% drags. The aligned compositor interval p95 was 17.6 to 18.5 ms. Desktop results have no matching pre-change desktop baseline. The Flows transition needs separate profiling because the longest UI callback gaps there were 104 and 106 ms.

Pan images share a 12,582,912-pixel budget during drag and idle preparation. Each capture checks the remaining space after the asynchronous snapshot returns. This bounds retained image pixels, excluding in-flight snapshots, compositor copies and other preview caches. Discarded tabs release parked frames. The burst check counts attached pixels and verifies frame alignment. In a 4x headless stress run with 14 tabs, nine frames used 12,287,394 pixels. Software rendering was slow at this scale. Check a physical high-density display before drawing conclusions about real input latency.

## Sleeping tabs

```sh
python tests/tab_memory_test.py --control
python tests/tab_memory_test.py --settle
```

Run one command at a time. Both load 24 same-origin loopback pages with a touched 4 MiB array per document. Every page must finish before sampling starts. The control leaves tabs awake. The second run advances the idle check clock past the five-minute setting for one pass, then explicitly sleeps the remaining eligible tabs. The quick test without flags checks behavior without waiting for memory to settle.

The test pins the first inactive page and checks that it sleeps on the first idle pass while visible pages stay awake. With three mounted pages, the manual pass brings the sleeping count to 21. Six camera moves across three zoom levels must leave those pages unloaded. Waking the pin must preserve its shortcut, the selection and the camera.

The test samples the parent and child process tree using Gecko's `requestProcInfo` with no forced garbage collection. Compare within one platform. Windows reports committed memory and macOS uses a different system measure. Garbage collection, allocator reuse and child process startup can all move the totals.

The following baseline predates idle sleep for pinned cards. Each platform ran one pair of trials with three mounted pages and one additional pin kept awake. The first idle pass discarded one tab, and the manual pass brought the sleeping count to 20. After the camera moved, all 20 stayed unloaded. Waking one restored only that page.

| Platform | All awake at 32 s | Sleeping at 2 s | Sleeping at 12 s | Sleeping at 32 s |
| --- | ---: | ---: | ---: | ---: |
| Windows x64 | 891 | 897 | 745 | 743 |
| macOS arm64 | 832 | 795 | 693 | 712 |

The difference at 32 seconds was 148 MiB on Windows and 120 MiB on macOS for these synthetic pages. The savings per site depend on the workload and the processes that Firefox can release.

### Pinned cards and playback

**Settings → General → Keep pinned cards awake** defaults to off. When checked, the idle timer and **Sleep inactive cards now** skip pinned cards. You can still sleep one explicitly. Changing this preference leaves already sleeping pages alone. Like the idle timer, the setting stays local to the profile.

The quick test also checks Settings search, both sleep paths, the explicit override and turning the setting off again. Run `python tests/sleep_playback_test.py` to check a pin playing audio and a separate page with a leave-page handler. The generated track is silenced at the isolated profile's output so Gecko still registers active playback.

### Repeated sleep across six sites

Run `python tests/mixed_memory_test.py` in a development build. Six local test hostnames resolve to loopback in the temporary profile. Each serves four pages with one workload per site, covering long documents, canvas drawing, JavaScript objects, tables, byte buffers and workers.

The browser loads all 24 pages and settles for 30 seconds. The probe sleeps 21 background pages, waits 30 seconds and then runs 30 cycles. Each cycle wakes one page per site, including a pin. The probe checks for a fresh document on each page, waits a second, samples, sleeps the six pages and samples again after six seconds. It checks card identities, the selected page, pin membership and unloaded panels. A final sample follows another 30 seconds at rest. The timer is disabled during this run to keep transitions under test control. Use `--rounds`, `--interval` and `--settle` to vary the duration.

One headless development run per platform after Preview 53.4 produced these process tree totals in MiB. The middle two columns give the median sleeping sample for the first and last five cycles.

| Platform | All awake | Initial rest | Cycles 1–5 | Cycles 26–30 | Final rest |
| --- | ---: | ---: | ---: | ---: | ---: |
| Windows x64 | 1,274 | 687 | 701 | 705 | 697 |
| macOS arm64 | 1,291 | 658 | 656 | 631 | 634 |

Both runs started with 24 content processes and 31 child processes overall. Each of the 180 page restores per platform preserved the expected card state. Child process counts alternated between 16 after each batch woke and 10 after it slept. Windows finished 10 MiB above its initial rest sample, within the observed cycle range of 687–734 MiB. macOS finished 24 MiB below its initial rest sample.

There was no clear accumulation over these five-minute runs. This probe repeats a fixed batch of six background pages. Longer sessions with real sites, foreground navigation, extensions and media need separate measurements.

## Startup and session restoration

Run these commands against a development build. Each creates a disposable profile, populates it once and then restarts the browser three times without purging its caches. Change `--runs` to collect more samples. Use multiples of 12 for `--cards`.

```sh
python tests/startup_perf.py --cards 24
python tests/startup_perf.py --cards 240
python tests/startup_perf.py --cards 600
python tests/startup_perf.py --cards 240 --mode previous
python tests/startup_perf.py --cards 120 --mode all
```

Each set of 12 web cards adds a flow with a pin, a connection, a six-card group and a separate note. Groups alternate between collapsed and expanded. The probe checks the selected page, exact awake page IDs, sleeping panels and sidebar indicators, pin order, flow and group membership, URLs, widths, positions, connections, note contents and the canvas camera.

Times are milliseconds from process start. `interactive` marks the point when the startup cover releases input after layout. A timeout or storage error fails the sample. `pagesObserved` is an upper bound from automation polling after the cover disappears and the expected pages finish loading. It includes the delay in connecting the test harness. Other fields mark Gecko's first paint, the start of Kivo session restoration, storage capture, database connection and completion of workspace reconciliation.

### Development results after Preview 53.4

Median time to release input over three headless restarts with loopback pages. The baseline includes the fix for an empty viewport shifting the camera. The final run also skips provisional rendering, batches sidebar updates and reuses connector clearance calculations.

| Web cards | Pages awake | Windows x64 before | Windows after | macOS arm64 before | macOS after |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 24 | 1 | 688 | 690 | 764 | 652 |
| 240 | 1 | 1,445 | 982 | 972 | 765 |
| 600 | 1 | — | 1,345 | — | 969 |
| 240 | 6 previously awake | — | 1,038 | — | 936 |
| 120 | 120 | 1,282 | 1,049 | 1,147 | 966 |

With all 120 pages awake, the harness observed completed loads at 3,389 ms on Windows and 2,316 ms on macOS. The default mode kept 599 background pages unloaded in the largest workspace. These local runs measure repeat startup with a warm cache. Cold disk access, signed-in sites, extensions and desktop presentation can change the results.

## Background CPU and wakeups

Use a development build. Each command runs in a fresh profile with local pages.

```sh
python tests/idle_perf.py --settle 12 --seconds 30
python tests/idle_perf.py --page --settle 3 --seconds 8
python tests/idle_perf.py --float --settle 3 --seconds 8
```

The probe samples cumulative Gecko process CPU time at the start and end of each quiet interval. It sums the parent and children present at both readings. One fully occupied logical core is 100%. Check `churn` before comparing runs, since processes that appear or disappear between readings can lead to undercounts. All intervals below had matching process sets. On macOS the probe also reports the parent process's interrupt wakeups per second.

### Idle workspace

One headless run per platform used 24 pages across six local sites. Three cards were visible. The probe minimized and restored the window, put the 21 background cards to sleep, then repeated the window transitions. It checked that no pages remained active while minimized and that restoring the window preserved the sleeping cards.

| State | Windows x64 CPU | macOS arm64 CPU | Mac parent wakeups/s |
| --- | ---: | ---: | ---: |
| Canvas, all loaded | 1.33% | 2.60% | 4.80 |
| Minimized, all loaded | 1.65% | 2.28% | 3.03 |
| Canvas, 21 asleep | 0.31% | 0.60% | 2.50 |
| Minimized, 21 asleep | 0.93% | 1.08% | 2.03 |

Sleeping reduced the process count from 32 to 11 and coincided with lower CPU use on both systems. Minimizing alone gave mixed CPU results. These short sequential samples include browser housekeeping.

### Rolled-up Float

In Page mode, hiding the page with CSS left Gecko running an animation behind the rolled-up header. Float now marks hidden pages inactive and pauses its 750 ms canvas refresh until the content is visible again. Restoring Float reuses the same browsing contexts.

The same local animation moved the document and changed its title every 30 frames before and after the fix. Each rolled-up reading covered eight seconds after three seconds to settle.

| Rolled-up Page mode | Before | After |
| --- | ---: | ---: |
| Windows x64 CPU | 23.77% | 2.23% |
| macOS arm64 CPU | 28.28% | 3.45% |
| Mac parent wakeups/s | 133.51 | 4.87 |

The current probe also counts callbacks while the document is hidden. In a follow-up run, Page and Canvas modes received five to six callbacks over roughly 11 seconds each. Both resumed animation and returned the original page to the main window. Separate checks covered two live canvas pages and ongoing audio playback through roll-up and restore.

These headless tests measure CPU activity and wakeups. The Mac was on AC power and the Windows host had no reported battery. Estimating battery life requires a separate on-battery desktop run with a controlled display, real sites and representative background services.

## Large workspace responsiveness

Run against a development build. Each command starts a disposable profile with a 1440 × 960 window, the sidebar visible and the same local pages, notes, pins, groups and connections as the startup probe.

```sh
python tests/workspace_perf.py --cards 24
python tests/workspace_perf.py --cards 240
python tests/workspace_perf.py --cards 600
python tests/workspace_perf.py --cards 600 --dense
```

The normal run leaves room around each group so it can expand without entering Focus. It warms two flows, then alternates between them using the quick switcher. It expands and collapses a six-page group and alternates between a URL matching every page and a query with no matches in the Cards filter. Each action gets 20 samples by default. Use an even `--runs` count. The probe checks the active tab, group state, search result count, keyboard wraparound, scrolling to the last row, saved coordinates, Undo and that only the two requested pages are awake at the end.

`-sync` measures the time spent handling the action synchronously. `-two-frames` includes the wait for two animation callbacks, allowing a scheduled layout and a rendering opportunity. These headless timings do not measure physical display latency, animation completion or network loads.

### Development results after Preview 53.4

Each cell shows median / p95 milliseconds to the second callback. One run per platform and size. The baseline predates the layout, search and connector changes.

| Web cards | Action | Windows x64 before | Windows after | macOS arm64 before | macOS after |
| ---: | --- | ---: | ---: | ---: | ---: |
| 24 | Switch flow | — | 16.6 / 22.5 | — | 16.3 / 27.4 |
| 24 | Toggle group | — | 11.5 / 20.9 | — | 8.3 / 8.5 |
| 24 | Search | — | 17.2 / 26.0 | — | 16.7 / 17.2 |
| 240 | Switch flow | 33.2 / 42.0 | 30.7 / 36.5 | 19.7 / 24.9 | 19.8 / 28.3 |
| 240 | Toggle group | 85.9 / 104.4 | 12.5 / 18.7 | 51.6 / 58.5 | 8.4 / 16.7 |
| 240 | Search | 29.5 / 36.9 | 17.5 / 29.1 | 18.7 / 26.1 | 16.7 / 24.0 |
| 600 | Switch flow | 50.8 / 66.3 | 44.5 / 53.1 | 31.9 / 38.6 | 28.9 / 36.3 |
| 600 | Toggle group | 194.3 / 228.1 | 22.1 / 29.2 | 115.2 / 124.0 | 14.9 / 16.7 |
| 600 | Search | 30.6 / 52.2 | 18.8 / 25.9 | 28.0 / 35.8 | 16.7 / 24.1 |

Canvas-only group toggles now save the fold state without rebuilding the sidebar. A card move updates the affected position records, including every pane of a split card. Long searches keep the full result set and scrollbar range but render only nearby rows and the keyboard selection.

The pointer test drags one sleeping card back and forth for roughly 1.9 seconds. At 600 cards, p95 callback gaps during movement went from 4.7 to 5.6 ms on Windows and 23.6 to 8.5 ms on Mac. The final runs recorded 431 and 229 intervals respectively. Release to the second callback took 120 → 36 ms on Windows and 85 → 21 ms on Mac. Each run has only one release sample. Repeat the gesture before drawing conclusions about a machine's typical drop time.

`--dense` keeps the original overlapping rows and measures only flow switches. Connector routing reuses candidate channels within a draw and excludes obstacles outside the possible path span. A separate comparison against the original renderer matched 5,000 generated paths and their hit-test geometry. Dense scenes remain the slowest case at 600 cards, with median / p95 times of 65.4 / 85.1 ms on Windows and 44.2 / 60.9 ms on Mac.

## Long-running session stability

Run each command separately against a development build. The first uses three seconds between cycles. The second puts more pressure on cleanup. The final pair compares Float with a blank Gecko mini-window while keeping the same tab and workspace operations.

```sh
python tests/session_stability.py
python tests/session_stability.py --rounds 120 --interval .25
python tests/session_stability.py --rounds 80 --interval .25 --settle 20 --plain-window
python tests/session_stability.py --rounds 80 --interval .25 --settle 20
```

Each run starts a disposable profile with 24 pages from six loopback sites in two workspaces. Each cycle sleeps and wakes a different background tab in a rotation of six, opens and closes an extra tab, switches workspaces twice, then opens and closes a window. The Float run transfers the same live page, switches from Canvas to Page and back, and verifies that its browsing context returns intact. The test checks card identities, the pin, workspace membership, storage errors and the number of panels and mounted cards.

Read `start` and `settled` after equal idle periods (30 seconds by default). Memory values are in MiB. Compare process totals within each platform. `heap` measures allocations in the parent process. `live` counts weak references that still resolve for closed tabs, closed panels, window documents and removed Float canvases. Sleep deliberately reuses the detached panel, so the test checks its identity separately.

Only after the idle sample does the test request garbage and cycle collection (`collected`), then Gecko's memory pressure cleanup (`minimized`). These diagnostic samples show what can be reclaimed. The final Float check switches views 20 times in one additional window and checks the 750 ms refresh interval and wheel and pointer handlers on each switch.

### Headless development results

One fresh profile per row. The 60-cycle runs took about five minutes. The 120-cycle runs took about three and a half minutes. Peak is the highest process total sampled at the end of a cycle. The last column compares parent heap allocation before the first cycle and after the final idle period.

| Platform | Cycles | Start (MiB) | Peak (MiB) | Settled (MiB) | Heap (MiB) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Windows x64 | 60 | 1,265 | 1,544 | 1,355 | 302 → 311 |
| macOS arm64 | 60 | 1,285 | 1,448 | 1,410 | 334 → 352 |
| Windows x64 | 120 | 1,265 | 2,966 | 1,908 | 302 → 312 |
| macOS arm64 | 120 | 1,281 | 1,801 | 1,605 | 334 → 355 |

All four runs held at 25 main-window panels and three mounted cards at cycle boundaries. After 30 seconds idle, all tracked closed objects had cleared on both platforms without forced collection. The 120-cycle runs also passed all 20 repeated view switches in a single Float.

During the faster run, Windows still had 118 closed Float documents reachable at cycle 120. macOS had 14. Windows parent heap allocation fell from 1,029 to 312 MiB over the idle period, but the process tree still used 643 MiB more than at startup. Forced garbage and cycle collection barely changed that total. A separate memory pressure request reduced it to 1,482 MiB and reduced the child count from 31 to 28.

### Window comparison

Each run used 80 cycles, a 250 ms pause between cycles and 20 seconds idle at each end. Opening a blank window took less time than transferring a live page. The cycle counts and pauses match, but the elapsed times differ.

| Platform | Window | Start (MiB) | Peak (MiB) | Settled (MiB) | Closed documents at cycle 80 |
| --- | --- | ---: | ---: | ---: | ---: |
| Windows x64 | Blank | 1,294 | 2,354 | 1,684 | 72 |
| Windows x64 | Float | 1,319 | 2,433 | 1,695 | 68 |
| macOS arm64 | Blank | 1,281 | 2,291 | 1,909 | 80 |
| macOS arm64 | Float | 1,290 | 2,195 | 1,782 | 15 |

All tracked closed objects cleared during idle in each run. Rapid window creation can produce a large temporary backlog even without Float setup. There was no consistent increase specific to Float across these runs. The remaining question is whether total memory settles at a repeatable level across multiple bursts and long idle periods in one desktop session. Repeat with extensions, media playback and Sync before drawing conclusions about all-day use.

## Sync and storage performance

Run each command separately. Each run launches headless Gecko with disposable profiles and a local encrypted folder. The results cover the browser, SQLite and local storage. They exclude network latency and Kivo Cloud server processing.

```sh
python tests/sync_perf.py --notes 100
python tests/sync_perf.py --notes 1000
python tests/sync_perf.py --notes 1000 --automatic
```

The fixture uses roughly 4 KiB of text per note and seeds versions for 40 notes. The editor receives 40 input events with a 40 ms pause after each. Input time includes the editor handler and queued workspace capture. A temporary SQLite trigger counts committed workspace updates over the typing session, including startup and shutdown. The test removes the trigger before connecting Sync.

The two profiles join and exchange changes. After a warm-up, five full manual checks must leave both replica timestamps unchanged. A single edit must update only the originating replica. The peer checks the body and an earlier version. The test also checks SQLite integrity and reopens the profile. With `--automatic`, the editor receives a second burst while connected. The peer then verifies the complete automatically published text.

### Before and after

One paired run per platform and size. Times are milliseconds. Input uses median / p95. Unchanged Sync uses the median of five manual passes. Other operations are single samples. The receive time includes reconnecting and unlocking the paused peer.

| Notes | Operation | Windows x64 | macOS arm64 |
| ---: | --- | ---: | ---: |
| 100 | Input | 3.2 / 4.3 → 2.1 / 2.8 | 4.4 / 6.5 → 3.5 / 5.1 |
| 100 | Unchanged Sync | 45.0 → 37.9 | 22.5 → 17.6 |
| 1,000 | Input | 26.4 / 36.4 → 13.9 / 20.1 | 13.1 / 16.6 → 8.7 / 14.2 |
| 1,000 | History scan | 132.1 → 16.7 | 30.4 → 7.2 |
| 1,000 | Unchanged Sync | 161.8 → 75.8 | 54.4 → 34.7 |
| 1,000 | Publish one edit | 344.1 → 218.6 | 90.7 → 88.0 |
| 1,000 | Receive one edit | 393.2 → 243.7 | 118.4 → 78.0 |

The 1,000-note typing sessions recorded 10 → 9 SQLite updates on Windows and 9 → 8 on macOS. The 250 ms write timer is unchanged. The editor reuses serialized notes from SessionStore. The store keeps a validated workspace string for writes, other windows and concurrent edit checks. Sync lists the history directory once per scan and reuses the existing workspace when the merge leaves it unchanged.

Shorter operations did not consistently reduce every UI delay. For 1,000 notes, the median of the longest animation callback gaps per unchanged check went from 28.5 to 16.1 ms on Windows and 14.1 to 17.5 ms on Mac. The longest gap while typing went from 46.6 to 45.0 ms and 28.2 to 43.6 ms respectively. These callback intervals include browser scheduling and are sensitive to other work. Windows p95 input remains above a 60 Hz frame budget. Retest sustained editing with larger histories and a visible window.

In a separate 1,000-note run with automatic Sync, the local replica changed 1.97 seconds after the explicit flush on Windows and 2.56 seconds after it on macOS. The test polls file timestamps every 50 ms. Both peers received all 80 typed characters.

Run `storage_test.py`, `window_storage_test.py`, `sync_test.py`, `sync_race_test.py`, `sync_conflict_test.py` and `sync_stress_test.py` in the tests directory for restart, recovery, concurrent edits and damaged data. The race test propagates the revision saved during a remote edit before checking a same-size replacement with its original timestamp. The conflict test holds a background check open while the user clicks Apply. Previously that click could be ignored. Apply now waits for the check to finish and verifies both versions again.

## Media and attachment performance

Run `python tests/media_perf.py` with FFmpeg on the path. The probe launches headless Gecko with disposable profiles. It generates eight different 3840 × 2160 PNGs, one duplicate, eight SVGs, a WebM clip, silent WAV audio and an 8 MiB binary attachment. The PNGs compress well and exercise large decoded surfaces. Actual photographs, hardware video decoding and GPU memory need separate desktop measurements.

### Import and editing

Ranges cover two runs per platform before and after the changes. The import clock starts with file handles ready and includes storage and layout. It ends after three consecutive animation frames with all cards present and preview images loaded, plus a final sampling frame. Peak growth is the increase in Gecko parent-process resident memory sampled at animation callbacks. Shorter spikes can fall between samples.

| Measurement | Windows x64 | macOS arm64 |
| --- | ---: | ---: |
| Import to ready (ms) | 708–718 → 478–504 | 270–295 → 228–232 |
| Sampled peak growth (MiB) | 589–608 → 56–62 | 582–595 → 81–82 |
| Longest import callback gap (ms) | 52 → 34 | 30–35 → 22–23 |
| New object URLs during 20 edits | 150–156 → 0 | 180 → 0 |
| File cards retained out of 20 | 1 → 20 | 1 → 20 |

Previously an edit to an unrelated note replaced the audio element and interrupted playback. The probe starts both audio and video, edits the note 20 times with two animation frames per edit and checks that the original players are still running. It also verifies a title change, a replaced attachment, stacking order, rotated JPEG dimensions, original bytes and five full-size preview cycles.

After archiving the batch, all tracked object URLs were revoked. Three seconds later parent resident memory was 34–43 MiB above the initial level on Windows and 55–78 MiB above it on Mac. The probe requests memory minimization only after that idle sample. Production code never forces collection.

### Recreating missing thumbnails

An independent profile stores the eight PNGs, WebM and duplicate without previews, as happens with restored attachments. A second request checks reuse. This isolates local preview generation from Sync transport and backup decryption.

The importer reuses its sizing bitmap and closes it after thumbnail generation. When only originals are available, each window limits fresh image and video thumbnail jobs to three. Compared with one intermediate run using the old image-element decoder and unrestricted concurrency, sampled peak growth fell from 264 to 101–124 MiB on Windows and from 275 to 83–84 MiB on Mac. The batch took 184 → 269–270 ms on Windows and 141 → 101–107 ms on Mac. The Windows tradeoff warrants another look with larger photo libraries.

Run `python tests/media_test.py`, `python tests/files_test.py` and `python tests/canvas_shortcuts_test.py` for playback controls, PDF rendering, attachment recovery, drag and drop and original SVG display.

## Extension performance

Run these tests with a Mozilla-signed uBlock Origin XPI outside the source tree. The benchmark uses disposable profiles, directs external web requests to an unused loopback port and checks the extension ID, signature state and running background page after restart. The control keeps Gecko's built-in extensions.

```sh
python tests/extension_perf.py path/to/ublock.xpi
python tests/extension_perf.py path/to/ublock.xpi --awake-only --settle 40 --seconds 25
python tests/extension_perf.py path/to/ublock.xpi --sync
```

These headless development runs used uBlock Origin 1.78.0 (XPI SHA-256 `47351e2b1a14e7843153a2b8a7dc16d58b9152348abbf81562b631c818d06c2d`). The median time from process start to Kivo's interactive mark across three warm restores of 240 pages (239 sleeping) was 939 ms with the control and 922 ms with uBlock on Windows. Both Mac medians were 784 ms. The difference falls within run-to-run variation.

A separate workload used 24 local pages on six hosts. The first run sampled 15 seconds after eight seconds to settle at each checkpoint. The follow-up reversed the order and kept all pages awake for 40 seconds before sampling for 25 seconds. Values below are memory at the end of each sample in MiB and average CPU as a percentage of one core, summed across the browser process tree using `ChromeUtils.requestProcInfo()`. No process IDs changed between sample endpoints. Memory accounting varies by OS, so compare within each row.

| Platform | Checkpoint | Control MiB | With uBlock MiB | Control CPU | With uBlock CPU |
| --- | --- | ---: | ---: | ---: | ---: |
| Windows | All loaded | 1,179 | 1,432 | 4.04% | 5.68% |
| Windows | 21 sleeping | 647 | 685 | 3.23% | 2.85% |
| Windows | After 20 rounds | 657 | 713 | 0.35% | 1.35% |
| Mac | All loaded | 1,220 | 1,539 | 7.68% | 13.52% |
| Mac | 21 sleeping | 594 | 776 | 0.28% | 1.00% |
| Mac | After 20 rounds | 671 | 865 | 0.75% | 1.59% |
| Windows | Longer idle, all loaded | 1,223 | 1,470 | 2.94% | 1.33% |
| Mac | Longer idle, all loaded | 1,133 | 1,420 | 0.50% | 0.38% |

The larger CPU readings just after startup did not persist in the follow-up. The shared extension process used 0.015% of a core on Windows and 0.008% on Mac with uBlock in the longer sample. Memory remained higher with uBlock. Extensions can also run code in content processes. These paired runs cannot isolate every source of memory growth or establish a CPU improvement. Local fixtures omit real advertising traffic, remote filter updates and interactions with other installed add-ons.

Each round woke six cards, opened and closed one extra tab, then put the six back to sleep. All 120 restores completed per run, including the offscreen pinned card in each round. Selection, identities, pin state and four remaining browser panels were stable. The extension retained one view. Weak references to all 20 closed tab elements had cleared by the final sample before forced collection. Both controls and extension runs ended above their initial sleeping memory. A longer soak would be needed to assess slow growth.

### Extension Sync checks

The separate two-profile test uses a disposable shared folder. Before the change, three unchanged automatic checks enumerated extensions three times on Windows. Uninstalling a disabled extension left the enabled IDs unchanged and skipped the peer review update. Kivo now tracks extension changes and checks the revision before enumerating. Both platforms skipped all three repeated scans, kept disabled add-ons out of review, offered the missing extension after uninstall and cleared it after reinstall. Manual checks and the five-minute full check still refresh the inventory. A simulated inventory failure retried on the next automatic check.

Run `python tests/popup_login_test.py` separately to exercise a temporary extension's pinned toolbar panel on the canvas and in Flows after a local sign-in popup closes. This uses a returning profile with the first-run tour completed.

## Cloud and network performance

Run `python -B tests/cloud_perf.py ../kivo-cloud` with Node on the path and the Python dependencies from the Cloud Dockerfile. Pass `--legacy` when testing a checkout without listing ETags. The test creates a temporary database, two device credentials and two headless Kivo profiles. Only the fixture origin is routed to a loopback WSGI service. It injects disposable credentials into those requests, so timings exclude sign-in, OS key storage, TLS and proxy overhead. The Cloud account test covers sign-in separately.

The workload shares one note and a 4 MiB attachment. Each simulated slow request adds 100 ms at the service. The test triggers the ordinary window activation check, including its 400 ms debounce, and observes completion at roughly 100 ms intervals. It advances the browser clock to trigger the periodic check. Counts cover the vault storage API. Sizes count HTTP bodies only. Timings are single observations.

| Operation | Requests before → after | Windows before → after | Mac before → after |
| --- | ---: | ---: | ---: |
| Create vault | 15 → 10 | 312 → 312 ms | 226 → 218 ms |
| Join from second profile | 14 → 10 | 203 → 203 ms | 213 → 216 ms |
| Idle, simulated delay | 3 → 2 | 812 → 609 ms | 739 → 635 ms |
| Publish edit, simulated delay | 10 → 6 | 1,531 → 1,125 ms | 1,586 → 1,063 ms |
| Five-minute check | 14 → 8 | 4,206,603 → 12,271 B received | 4,206,599 → 12,267 B received |
| Manual verification | 10 → 7 | 4,206,516 B received both times | 4,206,512 B received both times |

An idle check still reads the vault header and requests an authorized listing. With an unchanged listing the test received 87 bytes instead of 561. A Windows run against Cloud commit `5b82a4c` received the full listing and retained the attachment savings. No poll interval changed. The client checks for changes again before writing and the server enforces the replica precondition atomically.

Each unlocked session tracks the size and tag of each verified Cloud object. A five-minute check reads the replicas and hashes local attachment files. A missing or damaged copy is repaired from Cloud. Unchanged remote attachment bytes are checked again on manual Sync or reconnect. A server-side change that preserves both the stored tag and length may go undetected until then. Folder Sync retains its periodic full reads.

### Network recovery and server cost

Both platforms repaired same-size local damage, fetched a changed asset tag, restored a missing remote object and retried a rejected stale write. After two injected HTTP 503 responses the automatic retry gaps were about four and eight seconds. The second device received the pending edit and original attachment. The test database passed SQLite's integrity check.

A separate 1,000-object fixture returned 3,690,030 body bytes over 30 full listings and zero over 30 unchanged conditional requests. Both paths still authorize the request, query SQLite and serialize the ordered rows to compute the tag. Mac handler CPU totaled about 80 ms for each batch. Windows thread CPU samples were too coarse to compare reliably. The optimization saves bandwidth and client parsing. Server CPU still scales with inventory size.

Python allocations traced during the two-profile exercise peaked at 4.07 MiB on Windows and 4.42 MiB on Mac. These measurements include the harness and exclude native SQLite allocations, browser memory and production worker overhead. The test covers a single active client at a time. Production concurrency and slow uplinks need separate measurements.

## Preview 53.5 packaged regression

These headless checks used disposable profiles with the local Windows x64 and macOS arm64 packages. Startup is the median of three warm process restarts with 239 of 240 pages asleep. The 600-card workspace timings include two animation callbacks per action, with 20 samples each.

| Check | Windows | macOS |
| --- | ---: | ---: |
| Startup to interactive | 803 ms | 913 ms |
| Switch flows, median | 44.5 ms | 36.2 ms |
| Toggle group, median | 20.8 ms | 15.8 ms |
| Search, median | 20.5 ms | 12.2 ms |
| Automatic folder Sync publication after flushing a note edit among 1,000 notes | 1.81 s | 2.62 s |

The idle follow-up kept 24 local pages awake and sampled process-tree CPU for 15 seconds at each offset. After putting 21 pages to sleep, it waited 15 seconds and sampled for another 30 seconds. Each percentage is relative to one core.

| Sample start | Windows | macOS |
| --- | ---: | ---: |
| 8 seconds | 2.66% | 8.90% |
| 40 seconds | 0.20% | 0.79% |
| 55 seconds | 2.97% | 0.82% |
| After sleep | 0.07% | 0.07% |

The later Windows increase shows how much short samples can vary. The measurements do not establish battery life or sustained idle cost. Both builds passed pan boundary, sleep protection, media cleanup and Sync restart checks. After 20 Float round trips the input listener counts remained stable and the final collection found no retained test windows or closed panels. Longer sessions with real sites and hardware rendering still need hands-on testing.

In the animated Float Canvas test, rolled-up CPU averaged 1.78% on Windows and 10.89% on macOS over eight seconds after a three-second wait. On a repeat with 12 seconds to settle and 15 seconds of sampling, the averages were 0.16% and 0.15%. Both runs restored the original page and resumed animation. Page mode also preserved the page, with five hidden callbacks on Windows and six on macOS over about 11 seconds.
