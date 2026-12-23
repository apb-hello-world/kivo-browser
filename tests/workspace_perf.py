"""Measure repeated workspace actions and actual pointer drags in Gecko."""
import argparse
import json
import math
from pathlib import Path
import statistics
import tempfile

from canvas_perf import static_sites
from startup_perf import seed
from storage_test import browser, demo, run, wait


def report(label, values):
    assert values, label
    print(label, json.dumps(dict(n=len(values), median=round(statistics.median(values), 2),
          p95=round(sorted(values)[math.ceil(len(values)*.95)-1], 2),
          worst=round(max(values), 2))), flush=True)


def actions(js, name, count, action, check):
    samples = run(js, """
        const frame=()=>new Promise(resolve=>window.requestAnimationFrame(resolve));
        const samples=[];
        for(let i=0;i<%d;i++) {
            await frame();
            const start=performance.now();
            %s
            const work=performance.now()-start;
            await frame();
            await frame();
            const elapsed=performance.now()-start;
            if (!(%s)) throw Error("Incorrect %s state at "+i);
            samples.push([work,elapsed]);
        }
        return samples;
    """ % (count, action, check, name))
    report(name + "-sync", [s[0] for s in samples])
    report(name + "-two-frames", [s[1] for s in samples])


def drag(js):
    js("m.restoreCamera({x:2450,y:-150,zoom:.28})")
    wait(js, "tile()?.offsetWidth > 180 && !m.moving()")
    x, y = js("""
        const b=tile().getBoundingClientRect();
        window.beginX=m.coordinates.get(targetCard).x;
        window.gaps=[];
        window.releaseDelay=null;
        window.addEventListener('pointerup',event=>{
            const start=event.timeStamp;
            window.requestAnimationFrame(()=>window.requestAnimationFrame(()=>{
                window.releaseDelay=performance.now()-start;
            }));
        },{capture:true,once:true});
        let last;
        function tick(){
            const now=performance.now();
            if(last && m.dragging()) gaps.push(now-last);
            last=m.dragging()?now:null;
            window.tickId=window.requestAnimationFrame(tick);
        }
        tick();
        return [Math.round(b.left+b.width/2),Math.round(b.top+b.height/2)];
    """)
    moves = [dict(type="pointerMove", x=x, y=y), dict(type="pointerDown", button=0)]
    for delta in [120, -40, 120, -40, 120]:
        moves.append(dict(type="pointerMove", x=x+delta, y=y+60, duration=380))
    moves.append(dict(type="pointerUp", button=0))
    js.call("WebDriver:PerformActions", actions=[dict(type="pointer", id="mouse",
            parameters={"pointerType":"mouse"}, actions=moves)])
    wait(js, "releaseDelay && !m.dragging() && m.coordinates.get(targetCard).x > beginX")
    gaps, release = js("window.cancelAnimationFrame(tickId); return [gaps,releaseDelay]")
    report("drag-frame-gap", gaps)
    print("drag-release", round(release, 2), flush=True)


def check_navigation(js):
    js("""
        m.openPalette();
        document.querySelector('.palette-filters button:nth-child(2)').click();
        window.results=document.querySelector('#palette-results');
        window.arrow=key=>inputField.dispatchEvent(new window.KeyboardEvent('keydown',{key,bubbles:true}));
        window.activeRow=()=>document.getElementById(inputField.getAttribute('aria-activedescendant'));
        window.visibleRow=i=>{
            const r=document.getElementById('palette-option-'+i)?.getBoundingClientRect();
            const box=results.getBoundingClientRect();
            return r && r.top>=box.top-1 && r.bottom<=box.bottom+1;
        };
        arrow('ArrowUp');
    """)
    wait(js, "activeRow()?.id==='palette-option-'+(pageCount-1) && visibleRow(pageCount-1)")
    js("arrow('ArrowDown')")
    wait(js, "activeRow()?.id==='palette-option-0' && visibleRow(0)")
    js("results.scrollTop=results.scrollHeight")
    wait(js, "visibleRow(pageCount-1)")
    assert js("""return activeRow()?.id==='palette-option-0' &&
        activeRow().getAttribute('aria-selected')==='true' &&
        (pageCount<=80 || results.querySelectorAll('[role=option]').length<pageCount)""")
    js("document.querySelector('#card-palette').hidePopover()")


def measure(js, count, runs, dense):
    js.call("WebDriver:SetWindowRect", width=1440, height=960)
    seed(js, count)
    js(f"window.denseRows={json.dumps(dense)}")
    js("""
        // Reserve room for expansion to avoid the deliberate Focus fallback.
        if(!denseRows){
            m.flows.forEach((flow,row)=>flow.tabs.forEach((t,col)=>{
                const pos=m.coordinates.get(t);
                pos.y=row*1800;
                if(col>=6) pos.x+=500;
            }));
            m.activeSpace().quickAccess.x=12500;
        }
        m.showLibrarySidebar();
        window.group=m.flows[0].cardGroups[0];
        window.targetCard=m.flows[0].tabs[3];
        m.coordinates.get(targetCard).locked=false;
        window.tile=()=>[...document.querySelectorAll('.map-tile')].find(n=>n.cardTab===targetCard);
        window.groupNode=()=>[...document.querySelectorAll('.cg-frame')].find(n=>n.group===group);
        window.chooseFlow=i=>{
            m.quickFlows();
            document.querySelectorAll('#quick-flow-menu .quick-go')[i].click();
        };
        chooseFlow(1);
    """)
    wait(js, "gBrowser.selectedTab === m.flows[1].tabs[0] && gBrowser.selectedTab.label==='Test' && !gBrowser.selectedTab.hasAttribute('busy')")
    js("chooseFlow(0)")
    wait(js, "m.current()===m.flows[0] && groupNode()?.offsetWidth && !m.moving()")
    actions(js, "flow", runs, "const index=(i+1)%2; chooseFlow(index);",
            "gBrowser.selectedTab===m.flows[index].tabs[0] && gBrowser.tabpanels.hasAttribute('data-canvas')")
    if dense:
        return
    actions(js, "group", runs, """
        groupNode().querySelector(i%2?'[data-cmd=fold]':'[data-cmd=expand]').click();
    """, """group.fold===!!(i%2) && groupNode().hasAttribute('data-fold')===group.fold &&
        !m.cardGroups.focused""")
    js("""m.openPalette();window.inputField=document.querySelector('#palette-query');
        document.querySelector('.palette-filters button:nth-child(2)').click()""")
    actions(js, "search", runs, """
        inputField.value=i%2?'no-such-card':'127.0.0.1';
        inputField.dispatchEvent(new window.Event('input'));
    """, """document.querySelector('.palette-footer [role=status]').textContent ===
        (i%2 ? 0 : pageCount)+' results'""")
    js("document.querySelector('#card-palette').hidePopover()")
    drag(js)
    check_navigation(js)
    assert js("""const ss=ChromeUtils.importESModule(
        "moz-src:///browser/components/sessionstore/SessionStore.sys.mjs").SessionStore;
        const saved=JSON.parse(ss.getCustomTabValue(targetCard,'cardbrowser-flows-v1'));
        return saved[2].x===m.coordinates.get(targetCard).x""")
    js("m.undoCanvas()")
    wait(js, "m.coordinates.get(targetCard).x===beginX")
    assert js("""return Array.from(gBrowser.tabs).filter(t=>!t.hasAttribute('pending')).length===2 &&
        group.fold && group.ids.length===6 && !m.database.error && !m.storageError""")
    print("PASS palette navigation, move persistence, Undo and sleep state", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cards", type=int, default=240)
    parser.add_argument("--runs", type=int, default=20)
    parser.add_argument("--dense", action="store_true", help="Only switch flows, preserving overlapping rows")
    args = parser.parse_args()
    if args.cards < 24 or args.cards % 12 or args.runs < 2 or args.runs % 2:
        parser.error("Use a multiple of 12 cards (at least 24) and a positive even run count")
    demo.PREFS += 'user_pref("cardbrowser.firstFlight.v1",true);\n'
    static_sites(count=1)
    with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp:
        with browser(Path(tmp)/"profile") as js:
            measure(js, args.cards, args.runs, args.dense)
