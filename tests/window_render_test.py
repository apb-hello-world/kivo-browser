"""Regression for stale sidebar branches and stale canvas tiles in the receiving window."""
from storage_test import demo, browser, wait
from pathlib import Path
import tempfile, time

demo.PREFS+='user_pref("cardbrowser.navigation.behavior","Always open");\n'
with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    with browser(Path(tmp)) as js:
        js("""const [a,b,c]=m.flows[0].tabs;
          m.activeSpace().free=true;
          m.links.set(b,{parent:m.identity(a)});
          for (const [i,t] of [a,b,c].entries()) {
            m.coordinates.set(t,{x:i*1600,y:0});
          }
          m.save();window.two=window.OpenBrowserWindow()""")
        wait(js,"window.two?.CardFlows?.storageReady")
        time.sleep(.6)
        js("""const o=window.two.CardFlows;o.closeOverview();
            window.two.gBrowser.selectedTab=o.flows[0].tabs[0]""")
        time.sleep(.6)
        js("""m.restoreCamera({x:-100,y:-200,zoom:.15});
              window.two.CardFlows.restoreCamera({x:-100,y:-200,zoom:.1})""")
        time.sleep(.6)
        def view(w):
            return js("""const w="""+w+""",d=w.document,o=w.CardFlows;
               return {count:o.flows[0].tabs.length,rows:d.querySelectorAll('#pins-sidebar .home-card').length,
               heads:[...d.querySelectorAll('#pins-sidebar .side-flow small')].map(e=>e.textContent),
               tiles:[...d.querySelectorAll('.map-tile')].map(e=>[o.flows[0].tabs.indexOf(e.cardTab),Math.round(e.getBoundingClientRect().left)]).sort(),
               error:o.storageError||null}""")
        print("initial",view('window'),view('window.two'))
        js("""const o=window.two.CardFlows;window.two.gBrowser.removeTab(o.flows[0].tabs[1],{animate:false})""")
        time.sleep(.5)
        print("closed",view('window'),view('window.two'))
        for w in ('window','window.two'):
            state=view(w)
            assert state['rows']==state['count']==len(state['tiles'])==2 and state['heads']==['2','0','0','0'],state
        for w,dest,delta in [('window.two','window',48),('window','window.two',32)]:
            before=view(dest)
            js("""const o="""+w+""".CardFlows,t=o.flows[0].tabs.at(-1);
               const pos=o.coordinates.get(t);o.coordinates.set(t,{...pos,x:pos.x+320});o.save()""")
            time.sleep(.6)
            after=view(dest)
            print(dest,after)
            assert after['rows']==after['count']==2 and after['heads'][0]=='2'
            assert len(after['tiles'])==2 and after['tiles'][1][1]-before['tiles'][1][1]==delta
        js("""window.gBrowser.removeTab(m.flows[0].tabs[1],{animate:false})""")
        time.sleep(.6)
        for w in ('window','window.two'):
            state=view(w)
            assert state['rows']==state['count']==len(state['tiles'])==1 and state['heads']==['1','0','0','0'],state
        js("window.two.close()")
        print("Rendered sidebar and canvas updated both ways without scrolling")
