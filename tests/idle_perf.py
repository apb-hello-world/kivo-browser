"""Sample Gecko process CPU time around quiet intervals in a disposable profile."""
import argparse
import ctypes
import json
from pathlib import Path
import sys
import tempfile
import time

from canvas_perf import static_sites
from mixed_memory_test import mixed_sites
from storage_test import browser, demo, run, wait


def mac_wakeups(pid):
    # Darwin rusage_info_v2 starts with a UUID and 18 uint64 counters.
    info = (ctypes.c_uint64 * 20)()
    if ctypes.CDLL(None).proc_pid_rusage(pid, 2, ctypes.byref(info)):
        raise OSError(f"Cannot sample wakeups for PID {pid}")
    return info[5]  # ri_interrupt_wkups


def counters(js):
    result = js.call("WebDriver:ExecuteAsyncScript", script="""
        const done = arguments[0];
        ChromeUtils.requestProcInfo().then(root => {
            const processes = [root, ...root.children].map(p => [p.pid, p.cpuTime]);
            done({processes, time:window.performance.now()});
        });
    """, args=[], newSandbox=True)["value"]
    processes = dict(result["processes"])
    parent = result["processes"][0][0]
    wakeups = mac_wakeups(parent) if sys.platform == "darwin" else None
    return result["time"], processes, parent, wakeups


def measure(js, args, phase):
    time.sleep(args.settle)
    start, before, parent, wakes = counters(js)
    time.sleep(args.seconds)
    end, after, pid, final_wakes = counters(js)
    assert pid == parent
    elapsed = end - start
    # CPU times are cumulative nanoseconds. Report one core as 100%.
    common = before.keys() & after.keys()
    usage = {p: (after[p] - before[p]) / (elapsed * 10000) for p in common}
    result = dict(phase=phase, seconds=round(elapsed / 1000, 2),
                  cpu=round(sum(usage.values()), 3), parent=round(usage[parent], 3),
                  processes=len(common), churn=len(before.keys() ^ after.keys()))
    if wakes is not None:
        result["parentWakeupsPerSec"] = round((final_wakes - wakes) * 1000 / elapsed, 2)
    print(json.dumps(result), flush=True)


def idle(js, args):
    js.call("WebDriver:SetWindowRect", width=1440, height=960)
    js("""m.closeOverview();
        window.cards = Array.from(gBrowser.tabs);
        m.restoreCamera({x:0, y:0, zoom:1});
        window.activeCount = () => cards.filter(t => t.linkedPanel &&
            t.linkedBrowser.docShellIsActive).length;
    """)
    wait(js, "cards.length === 24 && cards.every(t => t.label.startsWith('Mixed ') && !t.hasAttribute('busy'))")
    wait(js, "activeCount() > 0")
    measure(js, args, "canvas")
    js("window.beginActive=activeCount(); window.minimize()")
    wait(js, "document.hidden && !activeCount()")
    measure(js, args, "minimized")
    js("window.restore()")
    wait(js, "!document.hidden && activeCount() === beginActive")
    asleep = run(js, "return await m.sleepInactive(true)")
    print("Sleeping", asleep, flush=True)
    assert 0 < asleep < 24
    measure(js, args, "sleeping")
    js("window.minimize()")
    wait(js, "document.hidden && !activeCount()")
    measure(js, args, "sleeping-minimized")
    js("window.restore()")
    wait(js, "!document.hidden && activeCount() === beginActive")
    assert js("return cards.filter(t => t.hasAttribute('pending')).length") == asleep


def animation(js, args):
    js("""m.closeOverview();
        window.source = gBrowser.selectedTab;
        window.original = source.linkedBrowser.browsingContext.id;
        window.roll = () => f.document.getElementById("float-roll").click();
    """)
    wait(js, "source.label.startsWith('Frames')")
    js("""m.floatSelection([{t:source,x:0,y:0,w:860,h:620}]);
        window.f = [...m.floatViews].at(-1);
        window.page = () => m.floatBrowser(source);
        window.state = () => [page().docShellIsActive,page().contentTitle];
    """)
    wait(js, "page()?.docShellIsActive && page().browsingContext.id === original")
    if args.page:
        js("f.document.getElementById('float-return').click()")
        wait(js, "f.gBrowser.selectedBrowser === page() && page().docShellIsActive")
    measure(js, args, "page-visible" if args.page else "float-visible")
    visible = js("return state()")
    assert visible[0] and visible[1].startswith("Frames ")
    js("roll()")
    wait(js, "f.document.documentElement.hasAttribute('float-rolled')")
    wait(js, "!page().docShellIsActive && page().contentTitle === 'Hidden'")
    measure(js, args, "page-rolled" if args.page else "float-rolled")
    assert js("return state()") == [False, "Hidden"]
    js("roll()")
    wait(js, "page()?.docShellIsActive && !f.document.documentElement.hasAttribute('float-rolled')")
    wait(js, "page().contentTitle.startsWith('Frames ')")
    _, resumed, background = js("return page().contentTitle").split()
    print("Animation callbacks while hidden", background, flush=True)
    # Gecko throttles hidden documents. It may still deliver occasional
    # callbacks. Count them directly instead of relying on a title update
    # that only occurs every 30 frames.
    assert int(background) <= 2 * (args.seconds + args.settle) + 2
    wait(js, f"Number(page().contentTitle.split(' ')[1]) > {int(resumed)}")
    assert js("return page().browsingContext.id === original")
    js("f.close()")
    wait(js, "f.closed && source.linkedBrowser.browsingContext.id === original")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seconds", type=float, default=30)
    parser.add_argument("--settle", type=float, default=10)
    parser.add_argument("--float", action="store_true", dest="floating")
    parser.add_argument("--page", action="store_true", help="Measure Float page mode")
    args = parser.parse_args()
    if args.seconds <= 0 or args.settle < 0:
        parser.error("Use a positive interval and nonnegative settling time")
    demo.PREFS += 'user_pref("cardbrowser.firstFlight.v1",true);\n'
    if args.floating or args.page:
        static_sites(count=1, extra_html=b"""<script>
            let frames = 0, background = 0;
            document.addEventListener("visibilitychange", () => {
                if (document.hidden) {
                    background = 0;
                    document.title = "Hidden";
                }
            });
            function move() {
                document.body.style.transform = "translateX(" + (frames % 30) + "px)";
                if (document.hidden) background++;
                else if (++frames % 30 === 0) document.title = "Frames " + frames + " " + background;
                requestAnimationFrame(move);
            }
            move();
        </script>""")
    else:
        mixed_sites()
    with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp:
        with browser(Path(tmp) / "profile") as js:
            (animation if args.floating or args.page else idle)(js, args)
