# Canvas performance

## Recording a hitch

Press **Ctrl+Shift+F9** in the browser, or use **scripts/Launch Performance.cmd** when the browser is closed. Move the diagnostics window to the side or another monitor. Click **Record**, pan and zoom as usual, and press **Ctrl+Shift+F8** whenever a hitch stands out. Click **Stop & save**, then **Open folder**. Recordings are JSON files in `flows-profile/CardDiagnostics` for the normal launcher. Each recording stops after 10 minutes. Close the diagnostics window to stop measuring.

The monitor reads the browser display's refresh rate and plots the longest UI callback gap in each half-second. At 240 Hz the budget is 4.17 ms. Presented FPS counts Firefox compositor presentations. UI callbacks/s counts browser animation callbacks. Pan updates/s counts camera updates during a drag. These rates can differ when a page is animating, the pointer is stationary, or the mouse reports less often than the display refreshes. Gaps above 1.5 times the budget flag possible hitches. A still page can present few frames.

The file contains timestamped interaction markers (including new-card creation, flow changes in the editor, blank-card cancellation, wheel alignment, temporary maximization and zoom-out restoration) and half-second samples with frame intervals, UI callback gaps, pan update offsets, input counts and timing offsets, layout durations, panel counts, temporary pan frame counts, the number of prepared images at each event, zoom, focus, viewport dimensions and display information. All times except the start date are in milliseconds. An unavailable compositor interval sample is null. Traces contain no page content, URLs, titles, keystrokes or mouse positions. No trace is uploaded. Run `python tests/smoke.py --desktop --diagnostics` to exercise the window and verify a temporary saved trace.

## Measuring canvas motion

Run `python tests/smoke.py --desktop --perf` to measure the transition from Flows, two identical drags at 35% zoom and a drag at 100%. Add `--static` for twelve plain pages served only on loopback. Use `--burst` for two 7.5-second high-rate drags with 14 tabs at a window size of 1707 by 1330. For these longer runs the Firefox compositor buffer can wrap. Use translation counts and UI gaps for comparison when no compositor samples are available. The test runs in a temporary profile. Compare runs at the same display refresh rate and window size. The mouse trajectory is automated and its input rate may differ from your hardware.

- `present95` and `presentOver33` use Firefox compositor frame intervals in milliseconds, excluding the first idle interval. A static scene may have fewer presented frames.
- `p50`, `p95`, `worst` and `over33` describe browser window animation callback intervals. Long callback gaps can delay input even when the compositor continues an animation.
- `previewMoves` counts preview canvases used for the handoff. `translations`, `styles` and `tree` count observed style and child-list mutations in the deck. They are not frame counts.
