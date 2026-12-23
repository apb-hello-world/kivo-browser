"""Restart an oversized favorite and exercise eight handles in browser chrome."""
import tempfile, time
from pathlib import Path
from storage_test import browser, demo, wait

demo.PREFS += 'user_pref("cardbrowser.navigation.behavior","Always open");\nuser_pref("cardbrowser.gridSnap",false);\n'

with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp:
    profile = Path(tmp)
    with browser(profile) as js:
        js("""m.closeOverview();m.organize();
          const t=m.flows[0].tabs[1];
          m.widths.set(t,2100);m.heights.set(t,1200);m.saveWidth(t);
          m.togglePin(t);m.toggleFavorite(t);m.focusCard(t);""")
        wait(js,"m.isFitted(gBrowser.selectedTab)")
        time.sleep(.6)
    with browser(profile) as js:
        time.sleep(.7)
        print("restore",js("const t=gBrowser.selectedTab;return [m.widths.get(t),m.isFitted(t),m.camera(),!!document.querySelector('#fly')]"))
        assert js("""const t=gBrowser.selectedTab,d=gBrowser.tabpanels.getBoundingClientRect(),
          b=t.linkedBrowser.getBoundingClientRect();
          return m.isFitted(t) && m.isFavorite(t) && m.widths.get(t)===2100 && m.heights.get(t)===1200
            && b.width>d.width-60 && b.left>=d.left && b.right<=d.right+1 && b.bottom<=d.bottom+1""")
        assert js("return m.cardGroups.pinHidden(gBrowser.selectedTab)")
        js("""m.closeOverview();window.resizeTo(1380,900);
          m.cardGroups.setPinVisible(gBrowser.selectedTab,true);
          m.sizeCard(gBrowser.selectedTab,500,340);""")
        box="const b=m.board().find(b=>b.t===gBrowser.selectedTab);"
        for zoom in (1,.25):
            js(box+f"m.restoreCamera({{x:b.x-90/{zoom},y:b.y-90/{zoom},zoom:{zoom}}})")
            time.sleep(.4)
            for side in ('left','top','top-left','top-right','bottom-left','right','bottom','corner'):
                root='.live-card[data-current]' if zoom==1 else '.map-tile[data-active]'
                sel=root+' > .'+side+'-grip'
                if zoom==1 and side=='right':
                    sel=root+' > .card-grip'
                x,y,hit=js(f"""const el=document.querySelector('{sel}'),r=el.getBoundingClientRect(),
                  x=Math.round(r.x+r.width/2),y=Math.round(r.y+r.height/2);
                  return [x,y,document.elementFromPoint(x,y)?.className]""")
                assert 'card-grip' in str(hit),(side,hit,x,y)
                def rect():
                    return js(box+"return [b.x,b.y,b.x+b.w,b.y+b.h]")
                before=rect()
                dx=-12 if 'left' in side else 12 if 'right' in side or side=='corner' else 0
                dy=-12 if 'top' in side else 12 if 'bottom' in side or side=='corner' else 0
                js.call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",parameters={"pointerType":"mouse"},actions=[
                    dict(type="pointerMove",x=x,y=y,duration=0),dict(type="pointerDown",button=0),
                    dict(type="pointerMove",x=x+dx,y=y+dy,duration=120),dict(type="pointerUp",button=0)])])
                time.sleep(.1)
                after=rect()
                expected=[min(dx,0),min(dy,0),max(dx,0),max(dy,0)]
                assert all(abs((b-a)*zoom-d)<1 for a,b,d in zip(before,after,expected)),(zoom,side,hit,before,after)
            print("PASS eight directions",zoom)
    with browser(profile) as js:
        time.sleep(.5)
        assert js("return m.camera().zoom===.25 && !m.isFitted(gBrowser.selectedTab)")
        assert js("return m.isPinned(gBrowser.selectedTab) && !m.cardGroups.pinHidden(gBrowser.selectedTab)")
        assert js(box+"return [b.x,b.y,b.x+b.w,b.y+b.h]")==after
        print("PASS saved position, dimensions and zoom")
