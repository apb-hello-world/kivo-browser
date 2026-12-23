"""Time real process restarts with a disposable, populated Kivo profile."""
import argparse
import json
from pathlib import Path
import statistics
import tempfile
import time

from canvas_perf import static_sites
from storage_test import browser, demo, run, wait


def seed(js, count):
    wait(js, "gBrowser.tabs.length === 1 && gBrowser.selectedTab.label === 'Test'")
    js(f"window.pageCount = {count}")
    js("""
        m.closeOverview();
        const ss = ChromeUtils.importESModule(
            "moz-src:///browser/components/sessionstore/SessionStore.sys.mjs").SessionStore;
        const space = m.activeSpace(), notes = [];
        const base = gBrowser.selectedBrowser.currentURI.prePath;
        const hooks = m.storageHooks;
        space.free = true;
        const pins = [];
        // Batch the fixture like a workspace import. Only the selected page
        // needs a real document before the first restart.
        hooks.ready(false);
        try {
            for (let i = 0; i < window.pageCount; i++) {
                const row = Math.floor(i / 12), col = i % 12;
                if (row >= m.flows.filter(f => !f.unassigned).length)
                    m.flows.splice(row, 0, m.make("Flow " + row));
                const f = m.flows[row];
                const t = i === 0 ? gBrowser.selectedTab : gBrowser.addTab(base + "/" + i, {
                    createLazyBrowser:true, skipAnimation:true, inBackground:true,
                    lazyTabTitle:"Test " + i,
                    triggeringPrincipal:Services.scriptSecurityManager.createNullPrincipal({})
                });
                if (i) {
                    f.tabs.push(t);
                    ss.setCustomTabValue(t, "cardbrowser-asleep", "1");
                }
                m.coordinates.set(t, {x:col * 900, y:row * 700, locked:true});
                m.widths.set(t, 800);
                if (col === 1) pins.push(t);
                if (col === 2) m.links.set(t, {parent:m.identity(f.tabs[0])});
                if (col === 11) {
                    f.cardGroups = m.cardGroups.load([{
                        id:crypto.randomUUID(), name:"Group " + row, fold:row%2===0,
                        ids:f.tabs.slice(6).map(p => "p:" + m.identity(p))
                    }]);
                    notes.push({id:crypto.randomUUID(), space:space.id, flow:f.id,
                        title:"Checklist " + row, body:"- [ ] Review", x:-650, y:row*700, w:520, h:420});
                }
            }
            hooks.setPinOrder(pins);
        } finally {
            hooks.ready(true);
        }
        m.receiveNotes(notes);
        m.canvasItems.change();
        m.save();
        m.restoreCamera({x:-120, y:-100, zoom:.5});
    """)
    wait(js, "m.activeSpace().canvas?.zoom === .5 && !m.moving()")
    time.sleep(.5)
    run(js, "await m.database.flush()")


def snapshot(js):
    return js("""
        return {
            selected:m.identity(gBrowser.selectedTab),
            workspace:m.activeSpace().id,
            camera:m.camera(),
            pins:m.workspacePins().map(t => m.identity(t)),
            notes:m.noteBoxes().map(n => [n.id,n.flow,n.title,n.body,n.x,n.y]),
            flows:m.flows.map(f => [f.id, f.name,
                (f.cardGroups ?? []).map(g => [g.id,g.fold,g.ids]),
                f.tabs.map(t => [m.identity(t), t.linkedBrowser.currentURI.spec,
                    m.coordinates.get(t),m.widths.get(t),m.links.get(t)])])
        };
    """)


def restored(js, expected, count, awake_ids):
    wait(js, "!document.getElementById('kivo-startup')")
    timing = js("""
        const perf = window.performance, start = Services.startup.getStartupInfo();
        const mark = name => Math.round(perf.timeOrigin +
            perf.getEntriesByName("kivo-" + name)[0].startTime - start.process.getTime());
        return {firstPaint: start.firstPaint2 - start.process,
            restore:mark("restore-start"), storage:mark("storage-start"),
            connected:mark("storage-connected"), loaded:mark("storage-ready"),
            interactive:mark("interactive")};
    """)
    wait(js, f"""gBrowser.tabs.length === {count} &&
        Array.from(gBrowser.tabs).filter(t => !t.hasAttribute("pending")).length === {len(awake_ids)} &&
        Array.from(gBrowser.tabs).every(t => t.hasAttribute("pending") ||
            (!t.hasAttribute("busy") && t.label === "Test"))""")
    timing["pagesObserved"] = js("""
        return Math.round(window.performance.timeOrigin + window.performance.now()
            - Services.startup.getStartupInfo().process.getTime());
    """)
    assert js("""return !gBrowser.selectedTab.hasAttribute("pending") &&
        Array.from(gBrowser.tabs).every(t => !!t.linkedPanel !== t.hasAttribute("pending")) &&
        !m.storageError && !m.database.error""")
    assert set(js("""return Array.from(gBrowser.tabs)
        .filter(t => !t.hasAttribute("pending")).map(t => m.identity(t))""")) == awake_ids
    wait(js, """Array.from(document.querySelectorAll("#pins-sidebar .nav-card")).every(link =>
        link.title.includes("Sleeping") === link.cardTab.hasAttribute("pending"))""")
    assert js("""return Array.from(document.querySelectorAll("#pins-sidebar .pins-grid .nav-card"),
        link => m.identity(link.cardTab))""") == expected["pins"]
    actual = snapshot(js)
    for key in expected:
        if actual[key] != expected[key]:
            raise AssertionError((key, str(expected[key])[:500], str(actual[key])[:500]))
    return timing


def benchmark(profile, count, mode, runs):
    demo.PREFS += f'user_pref("cardbrowser.startup","{mode}");\n'
    with browser(profile) as js:
        seed(js, count)
        if mode == "previous":
            js("for (const t of m.flows[0].tabs.slice(1,6)) m.togglePageSleep(t)")
            wait(js, "m.flows[0].tabs.slice(1,6).every(t => !t.hasAttribute('busy') && t.label === 'Test')")
        expected = snapshot(js)
        assert sum(len(f[3]) for f in expected["flows"]) == count
        assert len(expected["notes"]) == len(expected["pins"]) == count // 12
    ids = [page[0] for flow in expected["flows"] for page in flow[3]]
    awake = {"active":1, "previous":6, "all":count}[mode]
    awake_ids = set(ids[:awake])
    samples = []
    for i in range(runs):
        with browser(profile, purge=False) as js:
            result = restored(js, expected, count, awake_ids)
            print("RESTORE", mode, count, i + 1, json.dumps(result), flush=True)
            samples.append(result)
    print("MEDIAN", mode, count, json.dumps({
        key:statistics.median(r[key] for r in samples) for key in samples[0]
    }), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cards", type=int, default=240)
    parser.add_argument("--mode", choices=["active", "previous", "all"], default="active")
    parser.add_argument("--runs", type=int, default=3)
    args = parser.parse_args()
    if args.cards < 12 or args.cards % 12 or args.runs < 1:
        parser.error("Use a positive multiple of 12 cards and at least one run")
    demo.PREFS += 'user_pref("cardbrowser.firstFlight.v1",true);\n'
    demo.PREFS += 'user_pref("cardbrowser.float.external",false);\n'
    static_sites(count=1)
    with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp:
        benchmark(Path(tmp) / "profile", args.cards, args.mode, args.runs)
