"""Float destinations, companion windows and camera isolation."""
import tempfile,time,json,threading
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from pathlib import Path
from storage_test import demo,browser,wait

class Page(SimpleHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b"""<title>Float test</title><script>
          addEventListener('resize',()=>{if(innerWidth<400)document.title='Crafting ingredients - WoW guide'});
        </script>""")

demo.PREFS+='user_pref("cardbrowser.firstFlight.v1",true);\n'
with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as t,ThreadingHTTPServer(("127.0.0.1",0),Page) as server:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    url="http://127.0.0.1:%d/"%server.server_port
    demo.SITES=[url]
    with browser(Path(t)/"profile") as js:
        time.sleep(.6)
        js("""m.closeOverview();window.dest=m.make("Raid prep");m.flows.push(dest);
          window.q=s=>f.document.querySelector(s);
          window.latest=()=>[...m.floatViews].at(-1);
          window.total=gBrowser.tabs.length;
          m.openFloat("""+json.dumps(url)+""");window.f=m.floatWindow""")
        wait(js,"q('#float-more')&&!q('#float-more').disabled")
        js("q('#float-compact').click()")
        assert js("return !q('#float-keep').clientWidth&&q('#float-origin').clientWidth>0")
        js("""window.hoverFloat=y=>f.synthesizeMouseEvent("mousemove",100,y,{button:0,buttons:0});
          hoverFloat(160)""")
        wait(js,"q('#navigator-toolbox').getBoundingClientRect().bottom<=6")
        assert js("return f.gBrowser.selectedBrowser.getBoundingClientRect().top<8")
        assert js("return f.document.elementFromPoint(100,11).id==='float-reveal'")
        js("hoverFloat(11)")
        wait(js,"q('#navigator-toolbox').getBoundingClientRect().top>=-1")
        print("PASS compact overlay and hover reveal")
        wait(js,"f.gBrowser.selectedBrowser.contentTitle==='Float test'")
        js("q('#float-roll').click()")
        wait(js,"q('#float-grip').textContent==='Crafting ingredients - WoW guide'")
        assert js("return q('#float-grip').title.includes('127.0.0.1') && q('#float-grip span').clientWidth>100")
        print("PASS rolled page follows document title changes")
        wait(js,"Math.abs(f.innerHeight-q('#nav-bar').clientHeight)<=1 && q('#browser').inert")
        wait(js,"!f.gBrowser.selectedBrowser.docShellIsActive")
        js("q('#float-roll').click()")
        wait(js,"f.outerHeight>100 && !q('#browser').inert")
        wait(js,"f.gBrowser.selectedBrowser.docShellIsActive")
        assert js("return !q('#float-keep').clientWidth && q('#float-origin').clientWidth>0")
        js("q('#float-compact').click();q('#float-more').click()")
        wait(js,"q('#float-menu:popover-open button')")
        js("""[...f.document.querySelectorAll('#float-menu section button')].find(b=>b.textContent==='Raid prep').click()""")
        wait(js,"f.closed&&m.current()===dest")
        js("window.source=gBrowser.selectedTab;m.floatPage(source)")
        time.sleep(.8)
        wait(js,"latest()?.document.getElementById('float-keep')&&latest().gBrowser.selectedBrowser.currentURI.schemeIs('http')")
        assert js("return gBrowser.tabs.length===total+1&&gBrowser.selectedTab===source")
        js("latest().close();m.newNote(null,null,dest);document.querySelector('#note-editor').close()")
        time.sleep(.35)
        print("PASS Keep picker, compact toolbar and independent page")
        js("""window.n=m.noteBoxes().at(-1);window.cam=JSON.stringify(m.camera());m.floatFlow(dest)""")
        wait(js,"latest()?.document.querySelectorAll('.float-tile').length>=2")
        js("window.f=latest()")
        time.sleep(.25)
        wait(js,"m.floatBrowser(source)?.hasLayers")
        js("q('#float-compact').click();hoverFloat(180)")
        wait(js,"q('#navigator-toolbox').getBoundingClientRect().bottom<=1")
        js("hoverFloat(11)")
        wait(js,"q('#navigator-toolbox').getBoundingClientRect().top>=-1")
        js("hoverFloat(180)")
        wait(js,"q('#navigator-toolbox').getBoundingClientRect().bottom<=1")
        js("f.dispatchEvent(new f.KeyboardEvent('keydown',{key:'Escape',cancelable:true}))")
        wait(js,"!f.document.documentElement.hasAttribute('float-compact') && q('#float-view')")
        print("PASS compact canvas reveal and keyboard recovery")
        js("""window.noteTile=()=>[...f.document.querySelectorAll('.float-tile')].find(b=>b.card===n);
          window.wheelNote=deltaY=>{
            const r=noteTile().getBoundingClientRect();
            noteTile().dispatchEvent(new f.WheelEvent('wheel',{deltaY,bubbles:true,
              clientX:r.left+r.width/2,clientY:r.top+r.height/2}));
          };
          wheelNote(200);
          for(let i=0;i<40 && q('#float-scene').style.getPropertyValue('--font')!=='15px';i++)wheelNote(-100);
          wheelNote(-100)""")
        assert js("""const r=noteTile().getBoundingClientRect(),v=q('#float-view').getBoundingClientRect();
          return !q('#float-view').hasAttribute('data-full')&&Math.abs(r.x-v.x)<1&&Math.abs(r.y-v.y)<1""")
        js("wheelNote(-100)")
        assert js("return q('#float-view').hasAttribute('data-full')&&!q('#float-detail textarea')&&noteTile().clientWidth>=q('#float-view').clientWidth-3")
        assert js("""const body=noteTile().querySelector('.float-note-body');
          return body.dispatchEvent(new f.WheelEvent('wheel',{deltaY:120,bubbles:true,cancelable:true}))
            && q('#float-view').hasAttribute('data-full')""")
        js("q('#float-compact').click()")
        wait(js,"q('#float-view').getBoundingClientRect().top<1")
        js("wheelNote(100)")
        wait(js,"noteTile().getBoundingClientRect().top>=2 && noteTile().getBoundingClientRect().top<6")
        # Start aligned at 100%. Exercise real wheel routing on both sides of
        # each threshold without depending on exact floating point equality.
        previous = 1
        for zoom in (.49, .47, .36, .34, .21, .19):
            js(f"""const tile=noteTile(), body=tile.querySelector('.float-note-body');
              const deltaY=Math.log({previous}/{zoom})/(.0018*32*.5);
              const ticks=Math.ceil(deltaY/3);
              for(let i=0;i<ticks;i++)body.dispatchEvent(new f.WheelEvent('wheel', {{
                deltaMode:1,deltaY:deltaY/ticks,altKey:true,bubbles:true,cancelable:true
              }}))""")
            assert js("""return [noteTile().hasAttribute('data-readable'),
              noteTile().hasAttribute('data-summary'),q('#float-scene').hasAttribute('data-map')]"""
            ) == [zoom >= .48, zoom < .20, zoom < .35], zoom
            previous = zoom
        assert not js("""return noteTile().querySelector('.float-note-body').dispatchEvent(
          new f.WheelEvent('wheel',{deltaMode:1,deltaY:1,bubbles:true,cancelable:true}))""")
        print("PASS Float note and web thresholds, native reading and modifier zoom")
        js("q('#float-compact').click();q('#float-tools button:first-child').click()")
        assert js("return !q('#float-view').hasAttribute('data-full') && JSON.stringify(m.camera())===cam")
        js("""window.dragCanvas=(x,y,dx,dy)=>{
            const mouse=(type,x,y,buttons=0)=>f.synthesizeMouseEvent(type,x,y,{button:0,buttons,clickCount:1});
            mouse("mousemove",x,y);mouse("mousedown",x,y,1);
            mouse("mousemove",x+dx,y+dy,1);mouse("mouseup",x+dx,y+dy);
          };
          const r=q('#float-view').getBoundingClientRect();
          dragCanvas(r.left+4,r.top+4,r.width-10,r.height-10)""")
        assert js("return f.document.querySelectorAll('[data-picked]').length===2")
        js("""window.startX=n.x;window.webX=m.board().find(b=>b.t===source).x;
          const r=noteTile().getBoundingClientRect();dragCanvas(r.left+20,r.top+10,38,15)""")
        assert js("return startX!==n.x && Math.abs((n.x-startX)-(m.board().find(b=>b.t===source).x-webX))<1")
        js("""q('#float-tools button:first-child').click();window.startWidth=n.w;
          const r=noteTile().handle.getBoundingClientRect();dragCanvas(r.right-6,r.bottom-6,-35,-25)""")
        assert js("return n.w<startWidth && JSON.stringify(m.camera())===cam")
        print("PASS Float marquee, mixed move and note resize")
        print("PASS note align and maximize without opening editor")
        assert js("""const s=q('#float-scene'),old=s.style.transform;
          q('#float-view').dispatchEvent(new f.WheelEvent('wheel',{deltaY:120,bubbles:true}));
          return old!==s.style.transform&&JSON.stringify(m.camera())===cam""")
        js("""[...f.document.querySelectorAll('.float-tile')].find(b=>b.textContent.includes('Untitled')).click();
           window.area=q('#float-detail textarea');area.value="Iron ore";area.dispatchEvent(new f.Event('input'))""")
        assert js("return q('#float-detail .note-toolbar') && q('#float-detail .note-markdown').textContent.includes('Iron ore')")
        assert js("return n.body==='Iron ore'&&m.noteBoxes().length===1")
        js("""q('#float-canvas').click();q('#float-tools button:last-child').click();
             const a=q('#float-detail input');a.value='Materials';a.dispatchEvent(new f.Event('input'))""")
        assert js("return m.noteBoxes().at(-1).title==='Materials'&&JSON.stringify(m.camera())===cam")
        js("q('#float-return').click()")
        wait(js,"q('.float-reader') && q('#float-return').getAttribute('aria-pressed')==='true'")
        assert js("return q('#float-grip')?.textContent==='Materials' || q('#float-edit').offsetWidth>0")
        assert js("return f===latest()")
        js("q('#float-close').click()")
        wait(js,"f.closed")
        js("m.floatSelection([{t:n,item:true,x:50,y:50,w:360,h:300},...m.board().slice(0,1)])")
        wait(js,"latest()?.document.querySelectorAll('.float-tile').length===2")
        js("latest().close();m.floatItem(n)")
        wait(js,"latest()?.document.querySelector('.float-reader')?.textContent.includes('Iron ore')")
        js("""window.reader=latest();window.rq=s=>reader.document.querySelector(s);
          reader.resizeTo(550,550)""")
        wait(js,"reader.innerWidth<=560")
        assert js("""const label=rq('#float-grip span'),close=rq('#float-close').getBoundingClientRect();
          return label.clientWidth>=label.scrollWidth && label.textContent===m.noteTitle(n) &&
            reader.innerWidth-close.right<20 && close.right<=reader.innerWidth""")
        print("PASS narrow note title and right-aligned controls")
        js("""
          rq('#float-edit').click();
          const field=rq('#float-detail textarea');
          field.value="- [ ] Iron ore";field.dispatchEvent(new reader.Event('input'));
          rq('.note-done').click()""")
        wait(js,"!reader.closed && rq('.float-reader .task input') && !m.canvasItems.editing(n)")
        js("rq('#float-compact').click();rq('.float-reader .task input').click()")
        assert js("return rq('.float-reader').clientHeight>0 && n.body==='- [x] Iron ore' && rq('#float-edit').clientWidth>0")
        js("rq('#float-edit').click()")
        assert js("return rq('.note-done').clientWidth>0 && rq('#float-detail textarea').value===n.body")
        js("rq('.note-done').click()")
        wait(js,"!reader.closed && rq('.float-reader .task input')?.checked")
        print("PASS standalone reader, Edit, Done and compact checklist")
        js("latest().close()")
        print("PASS flow, selection, independent camera and shared note")
        js("m.openFloat("+json.dumps(url)+");window.f=m.floatWindow")
        wait(js,"q('#float-more')&&!q('#float-more').disabled")
        js("q('#float-more').click()")
        wait(js,"q('#float-menu:popover-open>button')")
        js("""q('#float-menu>button').click();const a=q('#float-menu input');a.value='Crafting';
          a.dispatchEvent(new f.Event('input'));q('#float-menu>button').click()""")
        wait(js,"f.closed&&m.current().name==='Crafting'")
        print("PASS create flow and keep")
        js("""window.previous=gBrowser.selectedTab;window.snapshot=JSON.stringify(m.camera());
          window.menuFlow=node=>node.dispatchEvent(new MouseEvent("contextmenu",
          {button:2,clientX:120,clientY:180,cancelable:true,bubbles:true}));
          window.flowAction=()=>document.querySelector('#card-menu:popover-open [data-action=float]');
          m.openOverview()""")
        wait(js,"document.querySelector('#fly .flow-name')")
        js("menuFlow(document.querySelector('#fly .flow-name'))")
        assert js("return flowAction()?.clientWidth>0")
        js("flowAction().click()")
        wait(js,"latest()?.document.getElementById('float-view')")
        js("latest().close();m.closeOverview();m.toggleFloat();window.f=m.floatWindow")
        wait(js,"q('#float-launcher') && f.gURLBar.focused")
        js("""window.searchFloats=word=>{
          q('#float-launcher').click();
          const field=q('#float-browse input');
          field.value=word;field.dispatchEvent(new f.Event('input'));
        };searchFloats('Raid prep')""")
        wait(js,"q('#float-browse:popover-open section div button:last-child')")
        js("q('#float-browse section div button:last-child').click()")
        wait(js,"q('#float-view') && q('.float-tile') && q('#float-return').clientWidth")
        assert js("return !q('#float-welcome').clientWidth&&m.floatWindow===f")
        js("searchFloats('Materials');q('#float-browse section>button').click()")
        wait(js,"q('#float-detail input')?.value==='Materials'")
        js("q('.note-done').click()")
        wait(js,"q('.float-reader') && q('#float-grip span').textContent==='Materials'")
        js("q('#float-canvas').click()")
        wait(js,"q('.float-heading .note-icon')")
        js("searchFloats('Raid prep');q('#float-browse section>button').click()")
        wait(js,"f.gBrowser.selectedBrowser.currentURI.schemeIs('http')")
        assert js("return f===m.floatWindow&&gBrowser.selectedTab===previous&&JSON.stringify(m.camera())===snapshot")
        js("q('#float-canvas').click()")
        wait(js,"q('#float-view')&&f.document.querySelectorAll('.float-tile').length===3")
        time.sleep(.15)
        for delta in (100,250,150,-500):
            assert js('''q('#float-view').dispatchEvent(new f.WheelEvent("wheel",{deltaY:%d,bubbles:true,clientX:450,clientY:300}));
                return [...f.document.querySelectorAll(".float-tile")].every(b=>{
                 const css=f.getComputedStyle(b), r=b.getBoundingClientRect();
                 return ["Top","Bottom","Left","Right"].every(key=>css["border"+key+"Width"]==="1px")
                   && [r.top,r.bottom,r.left,r.right].every(Number.isInteger);
                })'''%delta)
        print("PASS four zoom steps, all tile borders 1px on pixel boundaries")
        js("""window.openSeparate=b=>{
          b.dispatchEvent(new f.MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:80,clientY:110}));
          q('#float-window-menu:popover-open button').click();
        };openSeparate(q('.float-tile'))""")
        wait(js,"latest()?.document.querySelector('#float-keep') && latest().gBrowser.selectedBrowser.currentURI.schemeIs('http')")
        js("latest().close()")
        wait(js,"!m.floatViews.size")
        js("openSeparate([...f.document.querySelectorAll('.float-tile')].find(b=>b.textContent.includes('Materials')))")
        wait(js,"latest()?.document.querySelector('#float-detail .note-toolbar')")
        assert js("return !!q('#float-scene') && latest()!==f")
        js("""window.second=latest();searchFloats('Materials');
            openSeparate(q('#float-browse section>button'))""")
        wait(js,"latest()!==second && latest()?.document.querySelector('#float-detail textarea')?.readOnly")
        js("second.close()")
        wait(js,"latest()?.document.querySelector('#float-detail .note-toolbar')")
        js("latest().close()")
        wait(js,"!m.floatViews.size")
        print("PASS separate Float windows for page and note")
        js("""window.floatCamera=q('#float-scene').style.transform;
          window.viewId=f.gBrowser.selectedBrowser.browsingContext.id;
          q('.float-tile').click()""")
        wait(js,"!q('#float-view')")
        assert js("return m.floatViews.size===0 && f.gBrowser.selectedBrowser.browsingContext.id===viewId")
        js("q('#float-canvas').click()")
        assert js("return q('#float-scene').style.transform===floatCamera")
        assert js("""return ['#float-return','#float-canvas','#float-launcher','#float-tools button:last-child','#float-tools button:first-child']
          .every(s=>q(s).getBoundingClientRect().height===32)""")
        js("m.newNote();document.querySelector('#note-editor').close()")
        wait(js,"q('#float-add-note').clientWidth")
        js("q('#float-add-note').click();q('#float-note-picker button').click()")
        assert js("return m.canvasItems.itemFlow(m.noteBoxes().at(-1))===dest && f.document.querySelectorAll('.float-tile').length===4")
        js("q('#float-close').click()")
        print("PASS overview menu and shortcut window flow, note, page with unchanged main view")
    server.shutdown()
