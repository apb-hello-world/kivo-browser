"""Exercise a single running Gecko session with a bounded, local workload."""
import argparse
import json
from pathlib import Path
import tempfile
import time

from mixed_memory_test import mixed_sites
from storage_test import browser, demo, run, wait


def prepare(js):
    js.call("WebDriver:SetWindowRect", width=1440, height=960)
    js("""
        m.closeOverview();
        Services.prefs.setIntPref("cardbrowser.sleepMinutes",0);
        window.cards=Array.from(gBrowser.tabs);
        window.anchor=gBrowser.selectedTab;
        window.readyPage=t=>t.label.startsWith("Mixed ") && t.linkedPanel &&
            !t.hasAttribute("pending") && !t.hasAttribute("busy");
        window.refs={};
        window.track=(kind,obj)=>(refs[kind]??=[]).push(Cu.getWeakReference(obj));
        window.listenerInfo=target=>Cc["@mozilla.org/eventlistenerservice;1"]
            .getService(Ci.nsIEventListenerService).getListenerInfoFor(target);
        window.homeSpace=m.activeSpace();
    """)
    wait(js, "cards.length===24 && cards.every(readyPage)")
    js("""
        window.otherSpace=m.makeSpace("Second");
        window.otherFlow=m.make("Reading");
        otherSpace.flows.push(otherFlow);
        m.spaces.push(otherSpace);
        window.second=cards.at(-1);
        m.moveCard(second,otherFlow);
        m.togglePin(cards[6]);
        window.ids=cards.map(m.identity);
        window.contextId=anchor.linkedBrowser.browsingContext.id;
        m.restoreCamera({x:0,y:0,zoom:1});
    """)
    wait(js, "m.activeSpace()===homeSpace && m.mounted(anchor) && !m.moving()")
    js("""
        window.batch=cards.slice(12,18);
        // Gecko detaches the panel on discard and reuses it on restore.
        window.sleepPanels=batch.map(t=>Cu.getWeakReference(document.getElementById(t.linkedPanel)));
    """)
    assert js("""return batch.every(t=>!m.mounted(t)) && anchor!==second &&
        new Set(batch.map(t=>t.linkedBrowser.currentURI.prePath)).size===6""")


def cycle(js, number, plain_window):
    js(f"window.roundNumber={number}")
    js("""
        window.sleeper=batch[roundNumber%batch.length];
        window.oldTitle=sleeper.label;
    """)
    run(js, "await m.sleepPage(sleeper)")
    wait(js, "sleeper.hasAttribute('pending') && !sleeper.linkedPanel")
    assert js("return sleepPanels[roundNumber%batch.length].get()?.isConnected===false")
    js("m.togglePageSleep(sleeper)")
    wait(js, "readyPage(sleeper) && sleeper.label!==oldTitle")
    assert js("return sleepPanels[roundNumber%batch.length].get()===document.getElementById(sleeper.linkedPanel)")
    js("""
        const url=sleeper.linkedBrowser.currentURI.prePath+"/"+(roundNumber%6);
        window.extra=gBrowser.addWebTab(url,{inBackground:true,skipAnimation:true});
    """)
    wait(js, "readyPage(extra)")
    js("""
        track("tabs",extra);
        track("closedPanels",document.getElementById(extra.linkedPanel));
        gBrowser.removeTab(extra,{animate:false});
        window.extra=null;
        m.switchSpace(otherSpace);
    """)
    wait(js, "m.activeSpace()===otherSpace && gBrowser.selectedTab===second && m.mounted(second)")
    js("m.switchSpace(homeSpace)")
    wait(js, "m.activeSpace()===homeSpace && gBrowser.selectedTab===anchor && m.mounted(anchor)")
    if plain_window:
        cycle_plain_window(js)
    else:
        open_float(js)
        show_page(js)
        show_canvas(js)
        close_float(js)
    check_workspace(js)


def cycle_plain_window(js):
    # Use the same Gecko mini-window creation path without Float setup or
    # a page transfer. This isolates the cost of opening browser chrome.
    js("""
        const {URILoadingHelper}=ChromeUtils.importESModule("resource:///modules/URILoadingHelper.sys.mjs");
        window.f=null;
        URILoadingHelper.openLinkIn(window,"about:blank","window",{
            triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal(),
            miniWindow:true,features:"alwaysontop=1,suppressinitialfullscreen,outerWidth=1280,outerHeight=720",
            resolveOnContentBrowserCreated(browser){window.f=browser.ownerDocument.defaultView;}
        });
    """)
    wait(js, "f?.gBrowser?.selectedBrowser")
    js("""
        track("plainDocs",f.document);
        f.addEventListener("unload",()=>{window.f=null;},{once:true});
        f.close();
    """)
    wait(js, "f===null")


def open_float(js):
    js("""
        m.floatSelection([{t:anchor,x:0,y:0,w:860,h:620}]);
        window.f=[...m.floatViews].at(-1);
    """)
    wait(js, "m.floatBrowser(anchor)?.browsingContext.id===contextId && f.document.querySelector('.float-live')")
    js('track("floatDocs",f.document)')


def show_page(js):
    js("""
        track("boards",f.document.getElementById("float-view"));
        f.document.getElementById("float-return").click();
    """)
    wait(js, "f.gBrowser.selectedBrowser===m.floatBrowser(anchor) && !f.document.getElementById('float-view')")


def show_canvas(js):
    js("f.document.getElementById('float-canvas').click()")
    wait(js, "f.document.querySelector('.float-live')")


def close_float(js):
    js('track("boards",f.document.getElementById("float-view"))')
    js("f.close();window.f=null")


def check_workspace(js):
    wait(js, """!m.floatViews.size && !m.floatBrowser(anchor) && !document.querySelector('.float-away') &&
        anchor.linkedBrowser.browsingContext.id===contextId && gBrowser.tabs.length===cards.length &&
        cards.every(readyPage) && m.mounted(anchor)""")
    assert js("""return cards.every((t,i)=>t.isConnected && m.identity(t)===ids[i]) &&
        m.isPinned(cards[6]) && gBrowser.selectedTab===anchor &&
        otherFlow.tabs.length===1 && otherFlow.tabs[0]===second && !m.storageError && !m.database.error""")


def repeat_float_switches(js):
    # Reusing one window catches handlers left behind by a previous board.
    # Gecko's native timer list doesn't identify individual JS intervals.
    open_float(js)
    show_page(js)
    js("""
        const add=f.setInterval.bind(f), clear=f.clearInterval.bind(f);
        const active=new Set();
        f.setInterval=(fn,delay,...args)=>{
            const id=add(fn,delay,...args);
            if(delay===750)active.add(id);
            return id;
        };
        f.clearInterval=id=>{active.delete(id);clear(id);};
        f.boardCounts=()=>[active.size,...["wheel","pointermove"].map(type=>
            listenerInfo(f).filter(info=>info.type===type).length)];
    """)
    baseline = js("return f.boardCounts()")
    for _ in range(20):
        show_canvas(js)
        counts = js("return f.boardCounts()")
        assert counts == [1, baseline[1]+1, baseline[2]+1], (counts, baseline)
        show_page(js)
        assert js("return f.boardCounts()") == baseline
    show_canvas(js)
    close_float(js)
    check_workspace(js)
    print("PASS 20 Float round trips with one refresh interval and stable input listeners", flush=True)


def sample(js, start, phase):
    data = run(js, """
        const root=await ChromeUtils.requestProcInfo();
        const mem=Cc["@mozilla.org/memory-reporter-manager;1"].getService(Ci.nsIMemoryReporterManager);
        const timers=Cc["@mozilla.org/timer-manager;1"].getService(Ci.nsITimerManager).getTimers();
        const repeating=timers.filter(t=>t.type!==Ci.nsITimer.TYPE_ONE_SHOT &&
            t.type!==Ci.nsITimer.TYPE_ONE_SHOT_LOW_PRIORITY);
        const mib=n=>Math.round(n/1048576);
        return {
            total:mib(root.children.reduce((n,p)=>n+p.memory,root.memory)), parent:mib(root.memory),
            heap:mib(mem.heapAllocated), heapOverheadPct:mem.heapOverheadFraction/100,
            jsHeap:mib(mem.JSMainRuntimeGCHeap), resident:mib(mem.residentFast),
            ghostWindows:mem.ghostWindows, children:root.children.length,
            panels:gBrowser.tabpanels.childElementCount, mounted:cards.filter(m.mounted).length,
            timers:timers.length, repeating:repeating.length,
            listeners:[window,document,gBrowser.tabContainer,gBrowser.tabpanels,anchor.linkedBrowser]
                .map(target=>listenerInfo(target).length),
            live:Object.fromEntries(Object.entries(refs).map(([k,items])=>[k,items.filter(r=>r.get()).length]))
        };
    """)
    print(phase, round(time.monotonic()-start, 1), json.dumps(data), flush=True)
    return data


def exercise(js, args):
    prepare(js)
    start = time.monotonic()
    time.sleep(args.settle)
    base = sample(js, start, "start")
    for i in range(1, args.rounds+1):
        cycle(js, i, args.plain_window)
        time.sleep(args.interval)
        current = sample(js, start, f"round-{i}")
        assert current["panels"] == base["panels"]
        assert current["mounted"] == base["mounted"]
    time.sleep(args.settle)
    sample(js, start, "settled")
    # Keep the entire timed workload free of forced garbage collections.
    for _ in range(3):
        js("Cu.forceGC();Cu.forceCC()")
        time.sleep(.4)
    final = sample(js, start, "collected")
    # Gecko can still be finishing the most recent closes. A whole series
    # of reachable panels or boards after collection is unexpected.
    if args.rounds >= 10:
        assert all(n <= 2 for n in final["live"].values()), final["live"]
    print("PASS session transitions and page identity", flush=True)
    run(js, """
        const mem=Cc["@mozilla.org/memory-reporter-manager;1"].getService(Ci.nsIMemoryReporterManager);
        await new Promise(resolve=>mem.minimizeMemoryUsage(()=>resolve()));
    """)
    sample(js, start, "minimized")
    if not args.plain_window:
        repeat_float_switches(js)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rounds", type=int, default=60)
    parser.add_argument("--settle", type=float, default=30)
    parser.add_argument("--interval", type=float, default=3)
    parser.add_argument("--plain-window", action="store_true",
                        help="Open a blank Gecko mini-window instead of a live Float for comparison")
    args = parser.parse_args()
    if args.rounds < 1 or min(args.settle, args.interval) < 0:
        parser.error("Use a positive round count and nonnegative delays")
    mixed_sites()
    demo.PREFS += 'user_pref("cardbrowser.firstFlight.v1",true);\n'
    with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp:
        with browser(Path(tmp)/"profile") as js:
            exercise(js, args)
