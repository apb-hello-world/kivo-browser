"""Exercise the one-grid sidebar and page/canvas transition with real browser chrome."""
import base64
import os
import tempfile
import time
from pathlib import Path
from storage_test import browser, demo, wait

demo.use_staged_runtime()
demo.PREFS+='user_pref("cardbrowser.navigation.behavior","Always open");\n'
demo.SITES=["https://example.invalid/"+str(n) for n in range(16)]
with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    with browser(Path(tmp)) as js:
        def shot(name):
            time.sleep(.45)
            if os.getenv("KIVO_SHOTS"):
                Path("dist/grid-"+name+".png").write_bytes(base64.b64decode(
                    js.call("WebDriver:TakeScreenshot",full=False)["value"]))

        js("""window.resizeTo(1300,850);m.closeOverview();m.organize();
            window.q=s=>document.querySelector(s);
            window.all=s=>[...document.querySelectorAll(s)];
            window.cards=m.rows().flatMap(r=>r.tabs);
            window.first=cards[0];
            for (const t of cards.slice(0,12)) m.togglePin(t);
            m.insert(cards[12],m.find(first));m.connect(first,cards[12],true);
            m.jumpCard(first)""")
        wait(js,"m.isFitted(first) && q('#kivo-view .view-switch')")
        shot("page")
        js("window.switchRect=()=>{const {left,top,width,height}=q('.view-switch').getBoundingClientRect();return [left,top,width,height]}")
        page_rect=js("return switchRect()")
        assert js("return !q('.live-card[data-current] .card-close').clientWidth")
        assert js("""return all('#pins-sidebar .pins-grid button').length===12 &&
          all('#pins-sidebar .pins-grid button').at(-1).offsetTop>q('.pins-grid button').offsetTop &&
          all('.side-list .home-card:not(.pin-origin)').length===cards.length-12 &&
          all('.pin-origin').length===1 && q('.pin-origin').textContent.includes('From ') &&
          q('.pin-origin').parentNode.querySelector('.tree-limb .home-card').cardTab===cards[12] &&
          !!q('.side-list .tree-options') && !q('#card-shortcuts button')""")
        rect=js("""const d=gBrowser.tabpanels.getBoundingClientRect(),r=first.linkedBrowser.getBoundingClientRect();
            return [r.left-d.left,r.right-d.right,r.bottom-d.bottom,r.top-d.top]""")
        print("page insets",rect)
        assert max(map(abs,rect))<=1
        js("q('.view-switch button:last-child').click()")
        wait(js,"m.camera().zoom<1 && !m.isFitted(first)")
        assert js("return m.cardGroups.hidden(first) && m.cardGroups.hidden(cards[1])")
        shot("canvas")
        canvas_rect=js("return switchRect()")
        assert page_rect==canvas_rect,(page_rect,canvas_rect)
        js("q('.view-switch button[aria-label=\"Fit selected page\"]').click()")
        wait(js,"m.isFitted(first)")
        js("""m.cardGroups.setPinVisible(cards[1],true);
              m.sizeCard(cards[1],540,360);
              const b=m.board().find(b=>b.t===cards[1]);
              m.restoreCamera({x:b.x-500,y:b.y-500,zoom:.25})""")
        wait(js,"all('.map-tile').some(n=>n.cardTab===cards[1])")
        def gesture(dx=0, shift=False):
            time.sleep(.35)
            x,y=js("""const r=all('.map-tile').find(n=>n.cardTab===cards[1]).getBoundingClientRect();
                      return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)]""")
            def key(kind):
                js.call("WebDriver:PerformActions",actions=[dict(type="key",id="kbd",actions=[dict(type=kind,value=chr(0xe008))])])
            if shift: key("keyDown")
            steps=[dict(type="pointerMove",x=x,y=y,duration=0),dict(type="pointerDown",button=0)]
            if dx: steps.append(dict(type="pointerMove",x=x+dx,y=y,duration=150))
            steps.append(dict(type="pointerUp",button=0))
            js.call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",parameters={"pointerType":"mouse"},actions=steps)])
            if shift: key("keyUp")
        gesture(shift=True)
        wait(js,"q('.map-tile[data-picked]') && m.camera().zoom===.25")
        gesture(48)
        wait(js,"m.camera().zoom===.25 && !m.isFitted(cards[1])")
        gesture()
        wait(js,"m.isFitted(cards[1]) && gBrowser.tabpanels.hasAttribute('data-page-view')")
        time.sleep(.4)
        assert js("""const r=cards[1].linkedBrowser.getBoundingClientRect(),d=gBrowser.tabpanels.getBoundingClientRect();
            return Math.abs(r.left-d.left)<1 && Math.abs(r.right-d.right)<1 && Math.abs(r.bottom-d.bottom)<1 &&
                m.widths.get(cards[1])===540 && m.heights.get(cards[1])===360""")
        js("q('.view-switch button:last-child').click()")
        wait(js,"m.camera().zoom===.25")
        print("PASS Shift-select, drag, click to edge-to-edge Page, return to canvas")
        js("q('.side-pins-heading').click()")
        wait(js,"!q('#pins-sidebar .pins-grid') && q('.side-pins-heading').ariaExpanded==='false'")
        js("q('.side-pins-heading').click()")
        wait(js,"all('#pins-sidebar .pins-grid button').length===12")
        assert js("""const r=s=>q('#pins-sidebar '+s).getBoundingClientRect();
            return r('.side-heading').bottom<=r('.kl-tabs').top &&
                r('.kl-tabs').bottom+12<=r('.pins-grid button').top &&
                r('.pins-grid button:last-child').bottom+10<=r('.side-filter').top &&
                r('.side-filter').bottom<=r('.side-list').top &&
                r('.side-list').bottom<=r('.side-browser-tools').top""")
        js("q('.side-toggle').click();q('#pins-sidebar .pins-grid button:nth-child(2)').click()")
        wait(js,"m.isFitted(cards[1])")
        assert js("return all('.side-flow').every(h=>h.getAttribute('aria-expanded')==='false')")
        js("""q('.side-toggle').click();const s=q('.side-filter');
              s.click();s.click()""")
        wait(js,"!q('#side-flow-menu') && q('.side-filter').ariaExpanded==='false'")
        js("""q('.side-filter').click();q('#side-flow-menu button:last-child').click();
              q('#pins-sidebar .pins-grid button').click()""")
        wait(js,"m.isFitted(first)")
        assert js("return all('.side-flow').length===1 && q('.side-flow').flow===m.flows.at(-1) && all('.pins-grid button').length===12")
        js("q('#pins-sidebar .side-heading #new-card').click()")
        wait(js,"m.current()===m.flows.at(-1)")
        print("PASS pinned shelf, child branch, filter, folding, new card and page switch")
