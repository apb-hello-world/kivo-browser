"""Direct group links in real browser chrome, with an isolated session restore."""
from pathlib import Path
import tempfile
import time
from storage_test import browser, demo, wait

demo.SITES = ["https://example.invalid/" + str(i) for i in range(4)]
demo.PREFS += 'user_pref("cardbrowser.firstFlight.v1",true);\n'
setup = """
    window.q=s=>document.querySelector(s);
    window.cg=m.cardGroups;
    window.frame=name=>[...document.querySelectorAll('.cg-frame')].find(n=>n.group.name===name);
    window.shift=name=>frame(name).querySelector('.cg-title').dispatchEvent(
        new PointerEvent('pointerdown',{bubbles:true,shiftKey:true,button:0}));
    window.lines=()=>document.querySelectorAll('#connection-lines path.group-link[d]').length;
    window.action=(selector,label)=>[...document.querySelectorAll(selector+' button')]
        .find(b=>!b.hidden&&b.textContent===label).click();
    m.restoreCamera({x:0,y:0,zoom:.25});
"""
with tempfile.TemporaryDirectory(dir=demo.ROOT) as temp:
    profile = Path(temp)/"profile"
    with browser(profile) as js:
        js(setup)
        wait(js, "m.board().length===4")
        js("m.newNote();q('#note-editor').close()")
        wait(js, "m.noteBoxes().length")
        js("""window.note=m.noteBoxes()[0];note.body='Original note';m.canvasItems.change();
            window.pages=m.board().map(b=>b.t);
            window.create=(name,start)=>{
              cg.create(pages.slice(start,start+2).map(t=>m.board().find(b=>b.t===t)));
              q('.cg-editor[open] input').value=name;q('.cg-editor[open] form').requestSubmit();
            };create('First',0)""")
        wait(js, "frame('First')&&!q('.cg-editor')")
        js("create('Second',2)")
        wait(js, "frame('Second')&&!q('.cg-editor')")
        js("""window.a=frame('First').group;window.b=frame('Second').group;
            m.freezeLayout(m.board());
            for(const [i,p] of pages.entries()){
                m.sizeCard(p,480,360);
                m.placeResizedCard({...m.board().find(box=>box.t===p),x:160+i*640,y:420});
            }
            note.y=1400;m.canvasItems.change();m.restoreCamera({x:0,y:0,zoom:.25})""")
        wait(js,"frame('First').querySelector('.cg-title').offsetWidth&&m.camera().zoom===.25")
        time.sleep(.3)
        def drag(source, target, dx=0, dy=0):
            x,y,u,v = js("""const point=n=>{
                const r=n.getBoundingClientRect();
                return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)];
            };return [...point("""+source+"""),...point("""+target+""")]""")
            js.call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",
                parameters={"pointerType":"mouse"},actions=[
                    dict(type="pointerMove",x=x,y=y),dict(type="pointerDown",button=0),
                    dict(type="pointerMove",x=u+dx,y=v+dy,duration=180),dict(type="pointerUp",button=0)])])
        def quick_connect():
            x,y=js("""const b=frame('First').querySelector('.cg-title').getBoundingClientRect();
                return [Math.round(b.x+b.width/2),Math.round(b.y+b.height/2)]""")
            js.call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",
                parameters={"pointerType":"mouse"},actions=[dict(type="pointerMove",x=x,y=y)])])
            wait(js,"!q('#canvas-socket').hidden")
        quick_connect()
        drag("q('#canvas-socket')","frame('Second').querySelector('.cg-title strong')")
        wait(js,"cg.linked(a,b)&&lines()===1")
        assert js("return cg.link(a,b,true)")
        js("frame('First').querySelector('[data-cmd=fold]').click()")
        wait(js, "a.fold&&cg.hidden(pages[0])")
        js("shift('First');shift('Second')")
        wait(js, "q('#canvas-selection strong').textContent==='2 selected'&&m.itemPicked(a)&&m.itemPicked(b)")
        assert js("return !m.cardSelection().length&&q('#group-selection').hidden")
        js("""window.positions=()=>pages.map(t=>m.board().find(box=>box.t===t).x);
            window.beforeDrag=positions()""")
        time.sleep(.3)
        title="frame('Second').querySelector('.cg-title strong')"
        drag(title,title,40,0)
        wait(js,"positions().every((x,i)=>x!==beforeDrag[i]&&x-beforeDrag[i]===positions()[0]-beforeDrag[0])")
        js("action('#canvas-selection','Connect pair')")
        wait(js, "lines()===1")
        assert js("return cg.linked(b,a)&&!cg.link(b,a)&&!cg.link(a,a)&&!cg.link(a,pages[0])")
        js("action('#canvas-selection','Disconnect pair')")
        wait(js, "lines()===0")
        js("action('#canvas-selection','Connect pair');m.clearCardSelection()")
        time.sleep(.3)
        quick_connect()
        js("q('#canvas-socket').click()")
        wait(js, "q('#cg-links:popover-open')")
        js("action('#cg-links','Connect · Original note')")
        assert js("return cg.linked(note,a)&&note.body==='Original note'&&cg.link(pages[2],a)")
        wait(js, "lines()===3")
        js("frame('Second').querySelector('[data-cmd=fold]').click()")
        wait(js, "b.fold&&cg.hidden(pages[2])&&lines()===3")
        js("a.name='Renamed';m.save()")
        time.sleep(1)
    with browser(profile,purge=False,urls=[]) as js:
        js(setup)
        wait(js, "frame('Renamed')&&frame('Second')&&lines()===3")
        js("""window.a=frame('Renamed').group;window.b=frame('Second').group;
            frame('Second').querySelector('[data-cmd=more]').click()""")
        js("action('#cg-menu','Ungroup cards')")
        wait(js, "!frame('Second')&&lines()===2")
        assert js("return !a.links.includes('g:'+b.id)&&cg.linked(a,m.noteBoxes()[0])")
        js("frame('Renamed').querySelector('[data-cmd=more]').click();action('#cg-menu','Select members')")
        wait(js, "m.cardSelection().length===2&&!m.itemPicked(a)&&!q('#canvas-selection').hidden")
        js("shift('Renamed')")
        wait(js, "m.itemPicked(a)&&!m.cardSelection().length&&q('#canvas-selection strong').textContent==='1 selected'")
        print("PASS group selection, direct group, page and note links, collapse, restart and ungroup")
