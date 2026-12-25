"""Canvas hit targets at map and live zoom, including direct note links."""
import base64
import os
from pathlib import Path
import tempfile
import time
from storage_test import browser, demo, wait

demo.SITES = ["https://example.invalid/" + str(i) for i in range(4)]
demo.PREFS += 'user_pref("cardbrowser.firstFlight.v1",true);\n'
with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as temp:
    profile=Path(temp)/"profile"
    with browser(profile) as js:
        js("""window.q=s=>document.querySelector(s);
          window.cg=m.cardGroups;
          m.restoreCamera({x:0,y:0,zoom:.25})""")
        wait(js,"m.board().length===4")
        js("""m.freezeLayout(m.board());
          window.pages=m.board().map(b=>b.t);
          for(const [i,t] of pages.entries()){
            m.sizeCard(t,600,480);
            m.placeResizedCard({...m.board().find(b=>b.t===t),x:160+i*800,y:260});
          }
          window.notes=['Plans','Details'].map((title,i)=>({
            title,body:'Sample text',space:m.activeSpace().id,id:crypto.randomUUID(),
            w:600,h:480,x:160+i*800,y:980}));
          m.canvasItems.all().push(...notes);m.canvasItems.save();
          cg.create(pages.slice(2).map(t=>m.board().find(b=>b.t===t)));
          q('.cg-editor[open] input').value='Test';q('.cg-editor[open] form').requestSubmit();
          window.web=i=>[...document.querySelectorAll('.sleep-card,.live-card:not(.card-out)')]
            .find(n=>(n.cardTab||n.querySelector('.card-strip')?.cardTab)===pages[i]);
          window.card=i=>[...document.querySelectorAll('.canvas-note')].find(n=>n.note===notes[i]);
          window.mid=n=>{let b=n.getBoundingClientRect();
            return [Math.round(b.x+b.width/2),Math.round(b.y+b.height/2)]};
          window.drawn=()=>m.noteEdges(m.graph()).filter(e=>e.directNote).length;
          m.restoreCamera({x:0,y:0,zoom:.25})""")
        wait(js,"q('.cg-frame')&&web(0)&&card(1)&&!q('.cg-editor')")
        js("window.folder=q('.cg-frame').group")
        def move(x,y,duration=0):
            return dict(type="pointerMove",x=x,y=y,duration=duration)
        def mouse(*actions):
            js.call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",
                parameters={"pointerType":"mouse"},actions=list(actions))])
        def capture(name):
            if os.environ.get("KIVO_CONTROLS_SHOTS"):
                (demo.ROOT/("dist/controls-"+str(name)+".png")).write_bytes(
                    base64.b64decode(js.call("WebDriver:TakeScreenshot",full=False)["value"]))
        def hover(source):
            x,y=js("return mid("+source+")")
            mouse(move(x-3,y),move(x,y))
            wait(js,"!q('#canvas-socket').hidden")
        def drag(source,dest,valid=True,approaches=(),at_start=False):
            hover(source)
            x,y=js("return mid(q('#canvas-socket'))")
            mouse(move(x,y,110))
            assert js("return q('#canvas-socket').matches(':hover')"),source
            u,v=js("return mid("+dest+")")
            mouse(dict(type="pointerDown",button=0))
            for side in approaches:
                x,y=js("""const b="""+dest+""".getBoundingClientRect();
                    return [Math.ceil(b.width/2)+10,Math.ceil(b.height/2)+10]""")
                dx,dy={"right":(x,0),"left":(-x,0),"top":(0,-y),"bottom":(0,y)}[side]
                mouse(move(u+dx,v+dy,90),move(u+dx//2,v+dy//2,80))
                path=js("return q('#connection-lines .draft').getAttribute('d')")
                mouse(move(u,v,90))
                assert js("return q('#connection-lines .draft').getAttribute('d')")==path
                assert js("return entryOf(q('#connection-lines .draft'),"+str(at_start).lower()+")")==side,(side,path)
            if not approaches:
                mouse(move(u,v,155))
            preview=js("""return [!q('#wire-target').hidden,q('#connection-lines .draft')?.getAttribute('d')]""")
            assert preview[0]==valid and preview[1] and "C" not in preview[1],(source,dest,preview)
            if valid:
                assert js("""const b=q('#wire-target').getBoundingClientRect(),[x,y]=mid("""+dest+""");
                    return x>b.left&&x<b.right&&y>b.top&&y<b.bottom"""),dest
                capture('target')
            mouse(dict(type="pointerUp",button=0))
            time.sleep(.13)
            assert js("return q('#wire-target').hidden&&!q('#connection-lines .draft')")
            if valid:
                paths=js("return [...document.querySelectorAll('#connection-lines g path')].map(p=>p.getAttribute('d'))")
                assert preview[1] in paths,(source,dest,preview,paths)
                return preview[1]
        for zoom in (.05,.17,.25,.35,.55,1):
            js(f"m.restoreCamera({{x:0,y:0,zoom:{zoom}}})")
            time.sleep(.38)
            hover('web(0)')
            capture(zoom)
            metrics=js("""return [web(0),card(0),q('.cg-frame')].map(n=>{
              const size=s=>{const b=n.querySelector(s)?.getBoundingClientRect();return b&&[b.width,b.height].map(Math.round)};
              return [size('[data-side=se]'),size('[data-side=e]'),size('.card-strip .card-tools')];
            })""")
            assert js("return q('#canvas-socket').getBoundingClientRect().width===26")
            assert js("return !q('.wire-port:not(#canvas-socket)')")
            if zoom==.05:
                assert js("return document.elementFromPoint(...mid(web(1))).closest('.map-tile')===web(1)")
                drag("web(0)","card(0)")
                assert js("return drawn()===1")
                js("m.unlink(m.noteEdges(m.graph())[0])")
            if zoom>=.17:
                for corner,edge,tools in metrics:
                    assert min(corner)>=16 and max(corner)<=19 and 8<=edge[0]<=10,metrics
            if zoom>=.35:
                assert metrics[0][2][1]>=21,metrics
            missed=js("""return [...document.querySelectorAll(
              '.cg-title button,.canvas-note header button,.card-strip button'
            )].filter(n=>{
              const [x,y]=mid(n);
              const r=gBrowser.tabpanels.getBoundingClientRect();
              if(!n.offsetWidth||x<r.left||y<r.top||x>=r.right||y>=r.bottom||n.disabled)return false;
              return !n.contains(document.elementFromPoint(x,y));
            }).map(n=>[n.className,n.title,document.elementFromPoint(...mid(n))?.className])""")
            assert not missed,(zoom,missed)
            if zoom==.35:
                drag("web(0)","card(0)")
                assert js("return drawn()===1")
                hover("card(0)")
                mouse(move(*js("return mid(q('#canvas-socket'))"),110),
                      dict(type="pointerDown",button=0),dict(type="pointerUp",button=0))
                wait(js,"q('#connections-menu:popover-open')")
                js("""[...q('#connections-menu').querySelectorAll('button')]
                  .find(n=>n.textContent.startsWith('Disconnect')).click()""")
                wait(js,"!drawn()")
        print("PASS button hit tests, screen-sized grips and side socket from 5% to 100%")
        js("m.restoreCamera({x:0,y:0,zoom:.17})")
        time.sleep(.4)
        hover("web(0)")
        x,y=js("return mid(q('#canvas-socket'))")
        mouse(move(x,y+26,95))
        js("m.redrawBoard()")
        time.sleep(.38)
        assert js("return !q('#canvas-socket').hidden")
        mouse(move(x,y,90))
        assert js("return q('#canvas-socket').matches(':hover')")
        mouse(move(x,y+26))
        wait(js,"q('#canvas-socket').hidden")
        js("""window.entryOf=(p,start)=>{
            const at=d=>p.getPointAtLength(start?d:p.getTotalLength()-d);
            const a=at(0),b=at(3);
            return Math.abs(a.x-b.x)>Math.abs(a.y-b.y)?(b.x>a.x?'right':'left'):(b.y>a.y?'bottom':'top')
          };
          notes[1].x=2720;m.canvasItems.change()""")
        time.sleep(.25)
        # A note owns the line even when it was the destination. Drop deep
        # inside the same note after deliberately changing the approach.
        elbow=drag("web(1)","card(0)",approaches=("top","bottom","right"),at_start=True)
        assert elbow.count("Q")==1,elbow
        capture("elbow")
        js("m.unlink(m.noteEdges(m.graph()).find(e=>e.directNote));notes[1].x=960;m.canvasItems.change()")
        wait(js,"!drawn()")
        print("PASS edge re-entry and down-then-left route to a note")
        drag("card(0)","card(0)",False)
        drag("card(1)","q('.cg-title')",approaches=("left",),at_start=True)
        assert js("return cg.linked(folder,notes[1])&&cg.link(folder,notes[1],true)")
        drag("web(0)","card(0)")
        assert js("return drawn()===1")
        drag("card(0)","card(1)")
        assert js("return drawn()===2")
        drag("card(1)","web(1)")
        assert js("return drawn()===3 && notes.every(n=>n.body==='Sample text')")
        drag("card(0)","web(0)",False)
        assert js("return drawn()===3")
        drag("q('.cg-title')","card(0)")
        assert js("return cg.linked(folder,notes[0])")
        js("q('.cg-title [data-cmd=fold]').click()")
        wait(js,"folder.fold")
        time.sleep(.3)
        hover("q('.cg-face')")
        assert js("""const n=q('.cg-frame'),b=n.getBoundingClientRect(),p=q('#canvas-socket').getBoundingClientRect();
          const depth=parseFloat(n.style.getPropertyValue('--depth'));
          return p.left>=b.right+depth+5||p.right<=b.left-5||p.top>=b.bottom+depth+5||p.bottom<=b.top-5""")
        drag("q('.cg-face')","web(1)",approaches=("bottom",))
        assert js("return cg.linked(folder,pages[1])")
        js("m.unlink(m.noteEdges(m.graph()).find(e=>e.directNote));m.save()")
        wait(js,"drawn()===2")
        print("PASS side drags on expanded and compact groups, notes and web cards")
    with browser(profile) as js:
        wait(js,"m.noteBoxes().length===2&&m.board().length>=2")
        js("m.restoreCamera({x:0,y:0,zoom:.17})")
        wait(js,"document.querySelectorAll('#connection-lines .group-link').length===2")
        assert js("""return [...document.querySelectorAll('#connection-lines .group-link')].some(p=>{
          const length=p.getTotalLength(),a=p.getPointAtLength(length),b=p.getPointAtLength(length-3);
          return b.y>a.y+2&&Math.abs(b.x-a.x)<.01;
        })""")
        assert js("""return m.noteEdges(m.graph()).filter(e=>e.directNote).length===2 &&
          m.noteBoxes().every(n=>n.body==='Sample text')""")
        print("PASS drawn links survive restart without editing note text")
