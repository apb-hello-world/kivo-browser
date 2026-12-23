"""Exercise real pointer input in the sidebar and verify both orders on restart."""
from pathlib import Path
import tempfile
import time

from sidebar_drag import drag_row
from storage_test import browser, demo, wait

demo.use_staged_runtime()
demo.SITES = ["https://example.invalid/" + str(i) for i in range(5)]
demo.PREFS += ('user_pref("cardbrowser.firstFlight.v1",true);\n'
               'user_pref("cardbrowser.navigation.behavior","Always open");\n')

with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as directory:
    profile = Path(directory) / "profile"
    with browser(profile, urls=demo.SITES) as js:
        js("""
            m.closeOverview();
            window.flow = m.flows[0];
            window.tabs = [...flow.tabs];
            window.order = () => flow.tabs.map(t => tabs.indexOf(t));
            window.row = t => [...document.querySelectorAll("#pins-sidebar .home-card")].find(n => n.cardTab === t);
            window.point = (i, ratio) => {
                const r = row(tabs[i]).querySelector(".side-link").getBoundingClientRect();
                return {x: Math.round(r.left+45), y: Math.round(r.top+r.height*ratio)};
            };
        """)
        wait(js, "tabs.length === 5 && tabs.every(row)")
        wait(js, """(() => {
            const p = point(0,.5);
            const previous = window.lastPoint;
            window.lastPoint = p;
            return p.y === previous?.y && p.x === previous.x &&
                row(tabs[0]).contains(document.elementFromPoint(p.x,p.y));
        })()""")

        def drag(source, target, ratio, **options):
            points = js(f"return [point({source},.5),point({target},{ratio})]")
            drag_row(js.call, *points, **options)
            assert js("return !document.querySelector('#pins-sidebar :is([data-drop],[data-moving])')")

        drag(0, 2, .65)
        assert js("return order()") == [1,2,0,3,4]
        assert js("return !m.graph().parent.size")
        drag(0, 1, .35, cancel=True)
        assert js("return order()") == [1,2,0,3,4]
        drag(0, 1, .35)
        assert js("return order()") == [0,1,2,3,4]
        drag(2, 0, .5, shift=True)
        assert js("return m.graph().parent.get(tabs[2])===tabs[0]")
        drag(2, 1, .8)
        assert js("return !m.graph().parent.size")
        js("""
            flow.cardGroups = [{id:"test", name:"Group", icon:"folder", color:"#ff9977",
                ids:tabs.slice(2).map(t=>"p:"+m.identity(t))}];
            window.membersShown = () => [...document.querySelectorAll('.cg-children .home-card')]
                .map(n=>tabs.indexOf(n.cardTab));
            m.save();
        """)
        wait(js,"membersShown().length===3")
        drag(4, 2, .15)
        assert js("return membersShown()") == [4,2,3]
        assert js("return order()") == [0,1,2,3,4]
        drag(2, 3, .65)
        assert js("return membersShown()") == [4,3,2]
        drag(1, 0, .35)
        assert js("return order()") == [1,0,2,3,4]
        assert js("return !m.graph().parent.size")
        drag(4, 0, .35)
        assert js("return membersShown()") == [3,2]
        assert js("return order()") == [1,4,0,2,3]
        drag(4, 2, .65)
        assert js("return membersShown()") == [3,2,4]
        js("""
            window.dest = m.make("Drop target");
            m.flows.push(dest);
            window.heading = () => [...document.querySelectorAll("#pins-sidebar .side-flow")]
                .find(n => n.flow === dest);
            m.save();
        """)
        wait(js, "heading()")
        points = js("""
            const r = heading().getBoundingClientRect();
            return [point(0,.5), {x:Math.round(r.x+45), y:Math.round(r.y+r.height/2)}];
        """)
        drag_row(js.call, *points)
        assert js("return dest.tabs.length===1 && dest.tabs[0]===tabs[0]")
        drag(0, 1, .65)
        assert js("return !dest.tabs.length && order().length===5 && order()[1]===0")
        expected = js("return [flow.tabs.map(m.identity),flow.cardGroups[0].ids]")
        time.sleep(.3)
    with browser(profile, urls=[]) as js:
        wait(js, "m.flows[0].tabs.length===5 && document.querySelectorAll('.cg-children .home-card').length===3")
        assert js("const f=m.flows[0];return [f.tabs.map(m.identity),f.cardGroups[0].ids]") == expected
    print("PASS sidebar pointer reorder, cancel, explicit parent, group order and restart")
