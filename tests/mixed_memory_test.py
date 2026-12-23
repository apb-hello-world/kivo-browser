"""Measure repeated sleep/wake cycles across isolated sites in a fresh profile."""
import argparse
from pathlib import Path
import tempfile
import time

from canvas_perf import static_sites
from storage_test import browser, demo, run, wait
from tab_memory_test import sample


def mixed_sites():
    # Distinct registrable names exercise Gecko site isolation. Keep every
    # request on loopback and every resource deterministic across platforms.
    hosts = [f"fixture-{i}.test" for i in range(6)]
    demo.PREFS += f'user_pref("network.dns.localDomains", "{",".join(hosts)}");\n'
    static_sites(count=24, extra_html=b"""<script>
        const index = Number(location.pathname.slice(1));
        const kind = index % 6;
        if (kind === 0) {
            document.body.insertAdjacentHTML("beforeend", "<article>Reading</article>".repeat(1500));
        } else if (kind === 1) {
            const canvas = document.createElement("canvas");
            canvas.width = 1600;
            canvas.height = 1200;
            const ctx = canvas.getContext("2d");
            for (let y = 0; y < canvas.height; y++) {
                ctx.fillStyle = "hsl(" + y + " 50% 50%)";
                ctx.fillRect(0, y, canvas.width, 1);
            }
            document.body.prepend(canvas);
        } else if (kind === 2) {
            window.rows = Array.from({length: 25000}, (_, id) => ({id, text: "Entry " + id}));
        } else if (kind === 3) {
            document.body.insertAdjacentHTML("afterbegin",
                "<table>" + "<tr><td>Value</td><td>12</td></tr>".repeat(750) + "</table>");
        } else if (kind === 4) {
            window.buffer = new Uint8Array(8 * 1024 * 1024).fill(42);
        } else {
            const code = new Blob(["self.bytes = new Uint8Array(2097152).fill(1)"],
                {type: "text/javascript"});
            window.worker = new Worker(URL.createObjectURL(code));
        }
        document.title = "Mixed " + index + " " + performance.timeOrigin;
    </script>""")
    demo.SITES[:] = [url.replace("127.0.0.1", hosts[i % len(hosts)])
                     for i, url in enumerate(demo.SITES)]


def exercise(js, rounds, interval, settle):
    js.call("WebDriver:SetWindowRect", width=1440, height=960)
    js("""
        window.cards = Array.from(gBrowser.tabs);
        window.anchor = gBrowser.selectedTab;
        window.readyPage = t => t.label.startsWith("Mixed ") && t.linkedPanel &&
            !t.hasAttribute("pending") && !t.hasAttribute("busy");
        m.restoreCamera({x:0, y:0, zoom:1});
        Services.prefs.setIntPref("cardbrowser.sleepMinutes", 0);
    """)
    wait(js, "cards.length === 24 && cards.every(readyPage)")
    time.sleep(settle)
    origins, processes = js("""
        const browsers = cards.map(t => t.linkedBrowser);
        return [new Set(browsers.map(b => b.currentURI.prePath)).size,
            new Set(browsers.map(b => b.browsingContext.currentWindowGlobal.osPid)).size];
    """)
    print("Origins", origins, "content processes", processes, flush=True)
    assert origins == 6
    js("""
        window.background = cards.filter(t => !m.mounted(t) && t !== anchor);
        window.batch = Array.from(new Map(background.map(t =>
            [t.linkedBrowser.currentURI.host, t])).values());
        m.togglePin(batch[0]);
        window.ids = cards.map(t => m.identity(t));
        window.restores = 0;
        gBrowser.tabContainer.addEventListener("SSTabRestoring", () => window.restores++);
    """)
    assert js("return batch.length === 6")
    start = time.monotonic()

    def measure(phase):
        elapsed = round(time.monotonic() - start)
        return sample(js, f"{phase} ({elapsed}s)")

    loaded = measure("Loaded")
    assert loaded["sleeping"] == 0
    count = run(js, "return await m.sleepInactive(true)")
    assert count == js("return background.length"), count
    time.sleep(settle)
    resting = measure("Resting")
    assert resting["sleeping"] == count
    for i in range(1, rounds + 1):
        # The old title can survive SessionStore restore. Require a fresh
        # document to finish its workload before counting this wake.
        js("""window.oldTitles = batch.map(t => t.label);
            for (const t of batch) m.togglePageSleep(t)""")
        wait(js, "batch.every((t,j) => readyPage(t) && t.label !== oldTitles[j])")
        time.sleep(1)
        assert js("return restores") == i * 6
        assert measure(f"Awake {i}")["sleeping"] == count - 6
        assert run(js, "return await m.sleepInactive(true)") == 6
        time.sleep(interval)
        asleep = measure(f"Asleep {i}")
        assert asleep["sleeping"] == count and asleep["mounted"] == loaded["mounted"]
        assert js("""return gBrowser.selectedTab === anchor && m.isPinned(batch[0]) &&
            gBrowser.tabs.length === cards.length &&
            cards.every((t,i) => t.isConnected && m.identity(t) === ids[i]) &&
            background.every(t => t.hasAttribute("pending") && !t.linkedPanel)""")
    time.sleep(settle)
    assert measure("Settled")["sleeping"] == count
    print("PASS repeated sleep/wake, stable card identities, selection and pin")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rounds", type=int, default=30)
    parser.add_argument("--interval", type=float, default=6)
    parser.add_argument("--settle", type=float, default=30)
    args = parser.parse_args()
    mixed_sites()
    with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp:
        with browser(Path(tmp) / "profile") as js:
            exercise(js, args.rounds, args.interval, args.settle)
