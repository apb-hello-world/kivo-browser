"""Compare native Kivo with and without a signed uBlock Origin package."""
import argparse
import json
from pathlib import Path
import statistics
import tempfile
import time

from canvas_perf import static_sites
from mixed_memory_test import mixed_sites
from startup_perf import restored, seed, snapshot
from storage_test import browser, demo, run, wait


ADDON = "uBlock0@raymondhill.net"


def check_extension(js, enabled):
    js(f'window.addonId={json.dumps(ADDON)}')
    if not enabled:
        assert js("return !WebExtensionPolicy.getByID(addonId)")
        return
    wait(js, 'WebExtensionPolicy.getByID(addonId)?.extension?.backgroundState==="running"')
    print("Signed extension", run(js, """
        const {AddonManager:am}=ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
        const a=await am.getAddonByID(addonId);
        if(!a.isActive || a.temporarilyInstalled || a.signedState<am.SIGNEDSTATE_SIGNED)
            throw Error("Expected a signed, installed extension");
        return [a.version,WebExtensionPolicy.getByID(addonId).extension.startupReason];
    """))


def install(js, xpi):
    if xpi:
        js.call("Addon:Install", path=str(xpi), temporary=False)
    check_extension(js, bool(xpi))


def startup(profile, xpi, runs):
    with browser(profile) as js:
        seed(js, 240)
        install(js, xpi)
        expected = snapshot(js)
    samples = []
    for _ in range(runs):
        with browser(profile, purge=False) as js:
            timing = restored(js, expected, 240, {expected["selected"]})
            check_extension(js, bool(xpi))
            samples.append(timing["interactive"])
    print("Interactive ms", samples, "median", statistics.median(samples), flush=True)


def counters(js):
    return js.call("WebDriver:ExecuteAsyncScript", script="""
        const done=arguments[0];
        ChromeUtils.requestProcInfo().then(root=>{
            const processes=[root,...root.children].map(p=>[p.pid,p.type,p.cpuTime,p.memory]);
            const ext=WebExtensionPolicy.getByID(addonId)?.extension;
            done({processes,now:window.performance.now(),views:ext?.views.size??0,
                  sleeping:cards.filter(t=>t.hasAttribute("pending")).length,
                  panels:gBrowser.tabpanels.childElementCount,
                  closed:closedRefs.filter(r=>r.get()).length});
        });
    """, args=[], newSandbox=True)["value"]


def measure(js, label, args):
    time.sleep(args.settle)
    start = counters(js)
    time.sleep(args.seconds)
    end = counters(js)
    elapsed = end["now"] - start["now"]
    before = {p[0]: p[2] for p in start["processes"]}
    current = end.pop("processes")
    result = {k: v for k, v in end.items() if k != "now"}
    result["churn"] = len(before.keys() ^ {p[0] for p in current})
    for key, rows in [("tree", current), ("extensions", [p for p in current if p[1] == "extension"])]:
        cpu = sum(t - before[pid] for pid, _, t, _ in rows if pid in before)
        result[key] = dict(mib=round(sum(p[3] for p in rows)/1048576),
                           cpu=round(cpu/(elapsed*10000), 3), processes=len(rows))
    print(label, json.dumps(result), flush=True)
    return result


def churn(js, index):
    js("""
        window.oldTitles=batch.map(t=>t.label);
        for(const t of batch)m.togglePageSleep(t);
    """)
    wait(js, "batch.every((t,i)=>loaded(t)&&t.label!==oldTitles[i])")
    js(f"window.originIndex={index%6}")
    js("""
        const url=batch[originIndex].linkedBrowser.currentURI.spec;
        window.extra=gBrowser.addWebTab(url,{inBackground:true,skipAnimation:true});
    """)
    wait(js, "loaded(extra)")
    js("""
        closedRefs.push(Cu.getWeakReference(extra));
        gBrowser.removeTab(extra,{animate:false});
        window.extra=null;
    """)
    wait(js, "gBrowser.tabs.length===24 && !m.moving()")
    assert run(js, "return await m.sleepInactive(true)") == 6
    assert js("""return gBrowser.selectedTab===anchor && m.isPinned(batch[0]) &&
        cards.every((t,i)=>t.isConnected && m.identity(t)===ids[i]) &&
        background.every(t=>t.hasAttribute("pending") && !t.linkedPanel)""")


def workload(profile, xpi, args):
    with browser(profile) as js:
        wait(js, 'gBrowser.tabs.length===24 && Array.from(gBrowser.tabs).every(t=>t.label.startsWith("Mixed "))')
        install(js, xpi)
        run(js, "m.closeOverview();m.save();await Promise.resolve();await m.database.flush()")
    with browser(profile, purge=False) as js:
        check_extension(js, bool(xpi))
        js.call("WebDriver:SetWindowRect", width=1440, height=960)
        js("""
            m.closeOverview();
            window.cards=Array.from(gBrowser.tabs);
            window.anchor=gBrowser.selectedTab;
            window.closedRefs=[];
            window.loaded=t=>t.label.startsWith("Mixed ") && t.linkedPanel &&
                !t.hasAttribute("pending") && !t.hasAttribute("busy");
            m.restoreCamera({x:0,y:0,zoom:1});
        """)
        wait(js, "cards.length===24 && cards.every(loaded) && m.mounted(anchor) && !m.moving()")
        js("""
            window.background=cards.filter(t=>!m.mounted(t)&&t!==anchor);
            window.batch=Array.from(new Map(background.map(t=>[t.linkedBrowser.currentURI.host,t])).values());
            m.togglePin(batch[0]);
            window.ids=cards.map(m.identity);
            window.restores=0;
            gBrowser.tabContainer.addEventListener("SSTabRestoring",()=>window.restores++);
        """)
        assert js("return batch.length") == 6
        loaded = measure(js, "loaded", args)
        assert loaded["sleeping"] == 0
        if args.awake_only:
            check_extension(js, bool(xpi))
            return
        count = run(js, "return await m.sleepInactive(true)")
        assert count == js("return background.length"), count
        base = measure(js, "asleep", args)
        for i in range(1, args.rounds+1):
            churn(js, i)
            assert js("return restores") == 6*i
            if i % 5 == 0:
                print("Round", i, "reachable closed tabs", counters(js)["closed"], flush=True)
        end = measure(js, "settled", args)
        assert base["sleeping"] == end["sleeping"] == count
        assert base["panels"] == end["panels"] and base["views"] == end["views"]
        check_extension(js, bool(xpi))
        for _ in range(3):
            js("Cu.forceGC();Cu.forceCC()")
            time.sleep(.4)
        final = counters(js)
        print("Closed tabs after collection", final["closed"], "extension process MiB",
              round(sum(p[3] for p in final["processes"] if p[1]=="extension")/1048576))
        assert final["closed"] <= 2
        print("PASS sleep/wake, pin, selection, panels and extension views", flush=True)


def automatic_check(js):
    # Exercise the same debounced background pass as window activation.
    js("""
        window.flushed=false;
        window.finished=false;
        window.dispatchEvent(new window.Event("activate"));
    """)
    wait(js, "window.finished")


def extension_sync(root, xpi):
    demo.SITES = ["about:blank"]
    folder = root / "shared"
    folder.mkdir()
    with browser(root / "source") as a, browser(root / "peer") as b:
        for js, create in [(a, "true"), (b, "false")]:
            install(js, xpi)
            js('Services.prefs.setBoolPref("kivo.localSync.extensions",true)')
            assert ADDON in run(js, "return await m.syncOptions.inventory()")
            assert run(js, f"""return await m.folderSync.connect({json.dumps(str(folder))},
                "disposable test passphrase",{create},()=>true)"""), js("return m.folderSync.status")
        assert run(a, "return await m.folderSync.sync()")
        a("m.folderSync.pause()")
        run(b, """
            const {AddonManager:am}=ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
            const addon=await am.getAddonByID(addonId);
            await addon.disable();
        """)
        assert ADDON not in run(b, "return await m.syncOptions.inventory()")
        assert run(b, "return await m.folderSync.sync()")
        b("""
            window.reviewHidden=()=>document.getElementById("sync-review-extensions").hidden;
            const options=m.syncOptions, inventory=options.inventory, render=options.render;
            const flush=m.database.flush;
            m.database.flush=async function(...args){
                window.flushed=true;
                return flush.apply(this,args);
            };
            window.scans=0;
            options.inventory=(...args)=>{
                window.scans++;
                if(window.failInventory){
                    window.failInventory=false;
                    return Promise.reject(new Error("Test inventory unavailable"));
                }
                return inventory(...args);
            };
            options.render=(active,busy)=>{
                render(active,busy);
                if(window.flushed && active && !busy)window.finished=true;
            };
        """)
        assert b("return reviewHidden()"), "Disabled extensions must stay installed"
        automatic_check(b)
        b("window.scans=0")
        for _ in range(3):
            automatic_check(b)
        scans = b("return scans")
        print("Unchanged automatic extension inventories", scans, flush=True)
        b.call("Addon:Uninstall", id=ADDON)
        automatic_check(b)
        assert b("return !reviewHidden()"), "Uninstalled extension missing from peer review"
        assert scans == 0
        assert b("return scans>0")
        b("window.scans=0")
        assert run(b, "return await m.folderSync.sync()")
        assert b("return scans===1")
        install(b, xpi)
        automatic_check(b)
        assert b("return reviewHidden()")
        print("PASS background checks, disabled, uninstalled and reinstalled extensions", flush=True)
        b("window.scans=0;window.failInventory=true")
        assert run(b, "return await m.folderSync.sync()")
        automatic_check(b)
        assert b("return scans>=2")
        b("window.scans=0")
        automatic_check(b)
        assert b("return scans===0")
        print("PASS failed inventory retried on the next automatic check")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("xpi", type=Path, help="Signed uBlock Origin package")
    parser.add_argument("--runs", type=int, default=3)
    parser.add_argument("--rounds", type=int, default=20)
    parser.add_argument("--settle", type=float, default=8)
    parser.add_argument("--seconds", type=float, default=15)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--sync", action="store_true", help="Run the two-profile extension Sync check only")
    mode.add_argument("--awake-only", action="store_true", help="Measure loaded pages only, control first")
    args = parser.parse_args()
    if not args.xpi.is_file() or min(args.runs, args.rounds, args.seconds)<=0 or args.settle<0:
        parser.error("Supply an XPI and positive sampling settings")
    # Restrict the workload to local fixtures, including the extension's requests.
    demo.PREFS += """
        user_pref("cardbrowser.firstFlight.v1",true);
        user_pref("cardbrowser.sleepMinutes",0);
        user_pref("cardbrowser.float.external",false);
        user_pref("network.proxy.type",1);
        user_pref("network.proxy.http","127.0.0.1");
        user_pref("network.proxy.http_port",1);
        user_pref("network.proxy.ssl","127.0.0.1");
        user_pref("network.proxy.ssl_port",1);
        user_pref("network.proxy.no_proxies_on","localhost,127.0.0.1,.test");
    """
    with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp:
        if args.sync:
            extension_sync(Path(tmp), args.xpi.resolve())
            raise SystemExit(0)
        variants = [("signed", args.xpi.resolve()), ("control", None)]
        if args.awake_only:
            variants.reverse()
        else:
            static_sites(count=1)
            for label, xpi in variants:
                print("Startup", label, flush=True)
                startup(Path(tmp) / ("startup-" + label), xpi, args.runs)
        mixed_sites()
        demo.PREFS += 'user_pref("cardbrowser.startup","all");\n'
        for label, xpi in variants:
            print("Workload", label, flush=True)
            workload(Path(tmp) / label, xpi, args)
