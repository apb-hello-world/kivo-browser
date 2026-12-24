"""Measure an isolated Kivo process tree and verify inactive-tab behavior."""
from pathlib import Path
import argparse
import tempfile
import time

from canvas_perf import static_sites
from storage_test import browser, demo, run, wait


def sample(js, phase):
    # Gecko reports commit size on Windows and platform memory on macOS.
    # Process exit, GC and allocator reuse are asynchronous. Assert lifecycle
    # invariants, not a machine-dependent byte delta.
    result = run(js, """
        const root = await ChromeUtils.requestProcInfo();
        const mib = bytes => Math.round(bytes / 1048576);
        const children = root.children.reduce((sum, p) => sum + p.memory, 0);
        return {
          platform: Services.appinfo.OS,
          parentMiB: mib(root.memory),
          childrenMiB: mib(children),
          totalMiB: mib(root.memory + children),
          children: root.children.length,
          mounted: Array.from(gBrowser.tabs).filter(t => m.mounted(t)).length,
          sleeping: Array.from(gBrowser.tabs).filter(t => t.hasAttribute("pending")).length,
          prepared: m.readyFrames()
        };
    """)
    print(phase, result, flush=True)
    return result


def check_pin_preference(js):
    # Return the newly woken pin to the background, leaving it as the
    # only idle candidate. Exercise the real Settings control and search.
    js("m.restoreCamera({x:0, y:0, zoom:1})")
    wait(js, "!m.mounted(window.pin) && !m.moving()")
    js("""
        document.getElementById("card-settings").click();
        window.pinOption = document.querySelector("#settings-general #keep-pinned-awake");
        const query = document.getElementById("settings-search");
        query.value = "pinned sleep";
        query.dispatchEvent(new window.Event("input"));
    """)
    assert js("""return window.pinOption.closest("label.setting-match") !== null &&
        !window.pinOption.checked && !m.keepPinnedAwake()""")
    js("""
        window.pinOption.click();
        document.getElementById("card-options").hidePopover();
        document.getElementById("card-settings").click();
    """)
    assert js("return window.pinOption.checked && m.keepPinnedAwake()")
    js('document.getElementById("card-options").hidePopover()')
    assert run(js, "return await m.sleepInactive(false, Date.now() + 360000)") == 0
    assert run(js, "return await m.sleepInactive(true)") == 0
    assert js("return !!window.pin.linkedPanel && !window.pin.hasAttribute('pending')")
    run(js, "await m.togglePageSleep(window.pin)")
    wait(js, "window.pin.hasAttribute('pending') && m.isPinned(window.pin)")
    js("m.togglePageSleep(window.pin)")
    wait(js, "window.pin.linkedPanel && !window.pin.hasAttribute('busy') && !window.pin.hasAttribute('pending')")
    js("""
        document.getElementById("card-settings").click();
        window.pinOption.click();
        document.getElementById("card-options").hidePopover();
    """)
    assert not js("return m.keepPinnedAwake()")
    assert run(js, "return await m.sleepInactive(true)") == 1
    assert js("return window.pin.hasAttribute('pending') && m.isPinned(window.pin)")
    print("PASS pin preference search, idle and bulk exclusions, explicit override and reset")


def check_sleep(js, *, settle, control):
    js.call("WebDriver:SetWindowRect", width=1440, height=960)
    for _ in range(100):
        counts = js("""const tabs = Array.from(gBrowser.tabs);
            return [tabs.length, tabs.filter(t => t.label === 'Memory fixture').length,
                tabs.filter(t => t.hasAttribute('busy')).length,
                tabs.filter(t => t.hasAttribute('pending')).length]""")
        if counts == [24, 24, 0, 0]:
            break
        time.sleep(.2)
    else:
        raise AssertionError(f"Fixture tabs [total, ready, loading, pending] {counts}")
    js("""
        window.anchor = gBrowser.selectedTab;
        m.restoreCamera({x:0, y:0, zoom:1});
        Services.prefs.setIntPref('cardbrowser.sleepMinutes', 5);
    """)
    time.sleep(1)
    js("""
        // Pin the first idle candidate so the single automatic pass must
        // handle a pin, before the manual command can sleep anything.
        window.pin = m.spaces.flatMap(s => s.flows.flatMap(f => f.tabs))
            .find(t => t !== window.anchor && !m.mounted(t));
        m.togglePin(window.pin);
    """)
    assert js("return m.isPinned(window.pin) && !m.mounted(window.pin)")
    # New pins live in the sidebar by default. This test pans to the card
    # and verifies that its browser mounts in place on explicit wake.
    assert js("return m.cardGroups.hidden(window.pin)")
    js("m.cardGroups.setPinVisible(window.pin,true)")
    wait(js, "!m.cardGroups.hidden(window.pin)")
    if settle or control:
        time.sleep(10)
    assert sample(js, "Loaded")["sleeping"] == 0
    if control:
        # No tab discards. Include a short interval for the corresponding
        # sleep loop, which yields between pages.
        time.sleep(2)
        for elapsed, delay in [(2, 2), (12, 10), (32, 20)]:
            time.sleep(delay)
            assert sample(js, f"Awake control {elapsed}s")["sleeping"] == 0
        return
    assert run(js, "return await m.sleepInactive()") == 0
    assert run(js, "return await m.sleepInactive(false, Date.now() + 360000)") == 1
    assert sample(js, "One idle pass")["sleeping"] == 1
    assert js("""return m.isPinned(window.pin) && window.pin.hasAttribute("pending") &&
        !window.pin.linkedPanel && m.workspacePins().includes(window.pin)""")
    discarded = run(js, "return await m.sleepInactive(true)")
    time.sleep(2)
    after = sample(js, "Sleep inactive")
    assert after["sleeping"] == discarded + 1
    if settle:
        for elapsed, delay in [(12, 10), (32, 20)]:
            time.sleep(delay)
            assert sample(js, f"After {elapsed}s")["sleeping"] == after["sleeping"]
    assert js("""return Array.from(gBrowser.tabs).every(t => {
        const protectedPage = t === window.anchor || m.mounted(t);
        return protectedPage ? !t.hasAttribute("pending") && !!t.linkedPanel
                             : t.hasAttribute("pending") && !t.linkedPanel;
    })""")
    js("""
        window.asleep = Array.from(gBrowser.tabs).filter(t => t.hasAttribute("pending"));
        window.restored = 0;
        gBrowser.tabContainer.addEventListener('SSTabRestoring', () => window.restored++);
        window.target = window.pin;
        window.box = m.board().find(b => b.t === window.target);
    """)
    for zoom in (.1, .35, 1, .1, .35, 1):
        js(f"m.restoreCamera({{x:window.box.x, y:window.box.y, zoom:{zoom}}})")
        wait(js, f"m.camera().zoom === {zoom} && document.querySelector('.sleep-card')")
        assert js("""return window.restored === 0 && window.asleep.every(t =>
            t.hasAttribute("pending") && !t.linkedPanel)""")
    time.sleep(1)
    assert sample(js, "After camera moves")["sleeping"] == after["sleeping"]
    assert js("return !window.restored && gBrowser.selectedTab === window.anchor")
    camera = js("return m.camera()")
    js("m.togglePageSleep(window.target)")
    wait(js, """window.target.linkedPanel && !window.target.hasAttribute("pending") &&
        !window.target.hasAttribute("busy") && m.mounted(window.target)""")
    assert js("return window.restored === 1 && gBrowser.selectedTab === window.anchor")
    assert js("return m.isPinned(window.pin) && m.workspacePins().includes(window.pin)")
    assert js("return m.camera()") == camera
    assert sample(js, "Explicit wake")["sleeping"] == after["sleeping"] - 1
    print("PASS idle limits, visible protection, sleeping pin, camera moves and wake in place")
    if not settle:
        check_pin_preference(js)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--settle", action="store_true", help="sample through 32 seconds after sleep")
    mode.add_argument("--control", action="store_true", help="measure the same pages left awake")
    args = parser.parse_args()
    # Make each tab's document lifetime measurable even on a single origin.
    static_sites(count=24, extra_html=b"""<script>
        window.payload = new Uint8Array(4 * 1024 * 1024).fill(42);
        document.title = "Memory fixture";
    </script>""")
    with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp:
        with browser(Path(tmp) / "profile") as js:
            check_sleep(js, settle=args.settle, control=args.control)
