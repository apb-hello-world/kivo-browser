"""Transfer a container page into Float, navigate and return it without reloading."""
from contextlib import ExitStack
import tempfile
import threading
import json
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from storage_test import demo, browser, wait

class Site(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type","text/html")
        self.end_headers()
        if self.path=='/step':
            self.wfile.write(b'next' if advance else b'wait')
            return
        hits.append(self.path)
        self.wfile.write(b"""<!DOCTYPE html><input><div style="height:5000px"></div><script>
        if(location.pathname=='/read'){
          document.cookie='fixture=container';
          const field=document.querySelector('input');
          field.value='draft';
          let step=0;onclick=()=>field.value='clicked';
          history.pushState({},'', '/read#part');
          scrollTo(0,1234);
          setInterval(async()=>{
            if(step===0 && await (await fetch('/step')).text()==='next'){
              step++;field.value+='-edited';scrollTo(0,2099);
              history.pushState({},'', '/read#later');
            }
            document.title=[field.value,scrollY,document.cookie,step].join('|')
          },120)
        }else document.title='shell|'+document.cookie;
        </script>""")

hits=[]
advance=False
demo.PREFS+='user_pref("cardbrowser.firstFlight.v1",true);\n'
with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp, ThreadingHTTPServer(("127.0.0.1",0),Site) as server, ExitStack() as cleanup:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    cleanup.callback(server.shutdown)
    base="http://127.0.0.1:%d/"%server.server_port
    demo.SITES=[base]
    with browser(Path(tmp)/"profile") as js:
        js("""m.closeOverview();window.base="""+json.dumps(base)+""";
          window.a=gBrowser.addTab(base+'read',{userContextId:1,triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()});
          gBrowser.selectedTab=a;""")
        wait(js,"a.linkedBrowser.contentTitle.startsWith('draft|')")
        wait(js,"m.find(a)&&!a.hasAttribute('busy')")
        js("""window.id0=a.linkedBrowser.browsingContext.id;window.key0=m.identity(a);
          window.start=()=>{m.floatSelection([{t:a,x:0,y:0,w:860,h:620}]);window.f=[...m.floatViews].at(-1)};
          window.q=s=>f.document.querySelector(s);
          window.stored=()=>JSON.parse(m.database.data).spaces.flatMap(s=>s.flows.flatMap(f=>f.pages)).find(p=>p.id===key0)?.url;
          start()""")
        wait(js,"q('.float-tile')")
        wait(js,"q('.float-tile').getBoundingClientRect().width>100 && stored()===base+'read#part'")
        wait(js,"q('.float-tile canvas')?.width >= Math.min(600,q('.float-tile').clientWidth-1)")
        wait(js,"m.floatBrowser(a)?.browsingContext.id===id0")
        wait(js,"m.floatBrowser(a).hasLayers && stored()===base+'read#part'")
        assert js("""const b=m.floatBrowser(a),r=b.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
          return b.docShellIsActive && b.hasLayers && f.document.elementFromPoint(x,y)===b &&
            stored()===base+'read#part' && m.context(f.gBrowser.getTabForBrowser(b))===1""")
        js("""window.zoomFloat=deltaY=>{
          const r=m.floatBrowser(a).getBoundingClientRect();
          q('#float-view').dispatchEvent(new f.WheelEvent('wheel',{deltaY,bubbles:true,
            clientX:r.left+r.width/2,clientY:r.top+r.height/2}));
        };zoomFloat(250);
          const b=m.floatBrowser(a),r=b.getBoundingClientRect();
          window.corner=deltaY=>b.dispatchEvent(new f.WheelEvent("wheel",{deltaY,bubbles:true,
            altKey:true,clientX:r.right-12,clientY:r.bottom-12}));
          for(let i=0;i<40 && q('#float-scene').style.getPropertyValue('--font')!=='15px';i++)corner(-100)""")
        assert js("""const r=q('.float-tile').getBoundingClientRect(),v=q('#float-view').getBoundingClientRect();
          return (r.width>v.width||r.left>=v.left-1&&r.right<=v.right+1)&&
            (r.height>v.height||r.top>=v.top-1&&r.bottom<=v.bottom+1)""")
        js("corner(-100)")
        assert js("""const r=q('.float-tile').getBoundingClientRect(),v=q('#float-view').getBoundingClientRect();
          return !q('#float-view').hasAttribute('data-full')&&Math.abs(r.x-v.x)<1&&Math.abs(r.y-v.y)<1""")
        js("q('#float-compact').click()")
        wait(js,"q('.float-tile').getBoundingClientRect().top>=2 && q('.float-tile').getBoundingClientRect().top<6")
        wait(js,"Math.abs(m.floatBrowser(a).getBoundingClientRect().top-q('.float-heading').getBoundingClientRect().bottom)<2")
        js("corner(-100)")
        wait(js,"q('#float-view').hasAttribute('data-full')")
        assert js("return m.floatBrowser(a).clientWidth>=q('#float-view').clientWidth-5")
        wait(js,"q('.float-tile').getBoundingClientRect().top<1")
        js("q('#float-compact').click()")
        print("PASS compact live card border and edge-to-edge maximize")
        js("zoomFloat(100)")
        wait(js,"!q('#float-view').hasAttribute('data-full')")
        js("q('#float-view').dispatchEvent(new f.WheelEvent('wheel',{deltaX:1,deltaY:100,bubbles:true}))")
        wait(js,"m.floatBrowser(a).getBoundingClientRect().top<0")
        assert js("""const r=m.floatBrowser(a).getBoundingClientRect(),bar=q('#nav-bar').getBoundingClientRect();
          return !q('#TabsToolbar').getBoundingClientRect().height && bar.height>20 &&
            !!f.document.elementFromPoint(r.left+r.width/2,bar.top+20)?.closest('#nav-bar')""")
        js("q('#float-tools button:first-child').click()")
        wait(js,"m.floatBrowser(a).getBoundingClientRect().top>0")
        assert js("""const b=m.floatBrowser(a),r=b.getBoundingClientRect();
          return f.document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===b""")
        print("PASS automatic transfer, align, maximize, restore and header clipping")
        js("""const b=m.floatBrowser(a),r=b.getBoundingClientRect();
          for(const type of ["mousedown","mouseup"])f.synthesizeMouseEvent(type,r.left+r.width/2,r.top+r.height/2,{button:0,buttons:type==="mouseup"?0:1,clickCount:1},{isDOMEventSynthesized:true})""")
        wait(js,"m.floatBrowser(a).contentTitle==='clicked|1234|fixture=container|0'")
        assert js("return f.gBrowser.selectedBrowser===m.floatBrowser(a)")
        advance=True
        wait(js,"stored()===base+'read#later' && m.floatBrowser(a).contentTitle==='clicked-edited|2099|fixture=container|1'")
        js("q('.float-tile').click()")
        wait(js,"!q('#float-view')&&f.gBrowser.selectedBrowser.browsingContext.id===id0")
        assert js("return !q('#TabsToolbar').getBoundingClientRect().height")
        js("q('#float-canvas').click()")
        wait(js,"q('.float-live')")
        js("f.close()")
        wait(js,"f.closed && !m.floatBrowser(a)")
        assert js("""return a.linkedBrowser.browsingContext.id===id0 && m.identity(a)===key0 &&
          !m.floatBrowser(a) && a.linkedBrowser.contentTitle==='clicked-edited|2099|fixture=container|1' &&
          stored()===base+'read#later'""")
        print("PASS live Float input, draft, container cookie, storage, Page and Canvas, close")
        js("start()")
        wait(js,"q('.float-tile')")
        js("q('.float-tile').click()")
        wait(js,"f.gBrowser.selectedBrowser.browsingContext.id===id0 && q('#float-keep').textContent==='Return'")
        assert js("""const css=f.getComputedStyle(q('#float-keep'));
          return !q('#float-more').clientWidth&&css.borderTopRightRadius===css.borderTopLeftRadius&&parseFloat(css.borderTopRightRadius)>0""")
        js("q('#float-keep').click()")
        wait(js,"!m.floatBrowser(a) && a.linkedBrowser.browsingContext.id===id0")
        js("f.close()")
        wait(js,"f.closed")
        assert hits.count('/read')==1
        print("PASS explicit return without reload")
        js("m.floatLive(a);window.f=[...m.floatViews].at(-1)")
        wait(js,"f.gBrowser?.selectedBrowser?.browsingContext.id===id0 && q('#float-keep').textContent==='Return'")
        js("q('#float-keep').click()")
        wait(js,"f.closed && a.linkedBrowser.browsingContext.id===id0")
        assert hits.count('/read')==1
        print("PASS direct live window and return")
        js("""window.lazy=gBrowser.addTab(base+'sleeping',{createLazyBrowser:true,skipAnimation:true,
          inBackground:true,lazyTabTitle:'Sleeping',triggeringPrincipal:Services.scriptSecurityManager.createNullPrincipal({})});
          m.floatSelection([{t:lazy,x:0,y:0,w:720,h:500}]);window.f=[...m.floatViews].at(-1)""")
        wait(js,"q('.float-activate')?.textContent==='Wake on canvas'")
        js("q('#float-view').dispatchEvent(new f.WheelEvent('wheel',{deltaY:120,bubbles:true}))")
        assert js("return lazy.hasAttribute('pending')&&!lazy.linkedPanel") and '/sleeping' not in hits
        js("q('.float-activate').click()")
        wait(js,"m.floatBrowser(lazy)?.hasLayers")
        assert hits.count('/sleeping')==1
        js("f.close()")
        wait(js,"f.closed&&!m.floatBrowser(lazy)")
        print("PASS sleeping card stays lazy until explicitly activated")
        js("""window.c=gBrowser.addTab(base+'other',{triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()});""")
        wait(js,"c.linkedBrowser.contentTitle==='shell|'&&!c.hasAttribute('busy')")
        js("""window.cid=c.linkedBrowser.browsingContext.id;
          m.floatSelection([{t:a,x:0,y:0,w:550,h:430},{t:c,x:570,y:0,w:550,h:430}]);
          window.f=[...m.floatViews].at(-1)""")
        wait(js,"f.document.querySelectorAll('.float-live').length===2 && m.floatBrowser(a).hasLayers && m.floatBrowser(c).hasLayers")
        js("q('#float-roll').click()")
        wait(js,"q('#browser').inert && [a,c].every(t=>m.floatBrowser(t) && !m.floatBrowser(t).docShellIsActive)")
        js("q('#float-roll').click()")
        wait(js,"!q('#browser').inert && [a,c].every(t=>m.floatBrowser(t)?.docShellIsActive && m.floatBrowser(t).hasLayers)")
        assert js("return m.floatBrowser(a).browsingContext.id===id0 && m.floatBrowser(c).browsingContext.id===cid")
        print("PASS roll and restore both live pages in place")
        assert js("""return [a,c].every(t=>{
          const b=m.floatBrowser(t),r=b.getBoundingClientRect();
          return f.document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===b
        })""")
        js("""for(let i=0;i<40 && q('.float-live');i++)
            q('#float-view').dispatchEvent(new f.WheelEvent('wheel',{deltaY:100,bubbles:true}))""")
        wait(js,"!q('.float-live') && !m.floatBrowser(a).docShellIsActive && !m.floatBrowser(c).docShellIsActive")
        js("q('#float-tools button:first-child').click()")
        wait(js,"f.document.querySelectorAll('.float-live').length===2")
        js("m.jumpCard(a)")
        wait(js,"!m.floatBrowser(a) && a.linkedBrowser.browsingContext.id===id0 && m.floatBrowser(c)?.browsingContext.id===cid")
        import time
        time.sleep(.45)
        assert js("return !m.floatBrowser(a)")
        js("q('#float-close').click()")
        wait(js,"f.closed && !m.floatBrowser(c) && c.linkedBrowser.browsingContext.id===cid")
        print("PASS two interactive cards, independent containers, selective reclaim and Close")
        js("""window.batch=Array.from({length:5},(_,i)=>gBrowser.addTab(base+'large'+i,{
            triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()}));
          for(const t of batch)gBrowser.selectedTab=t""")
        wait(js,"batch.every(t=>t.linkedBrowser.contentTitle.startsWith('shell')&&!t.hasAttribute('busy'))")
        js("""m.floatSelection(batch.map((t,i)=>({t,x:i*220,y:0,w:210,h:300})));
          window.f=[...m.floatViews].at(-1)""")
        wait(js,"f.document.querySelectorAll('.float-live').length===3")
        time.sleep(.4)
        assert js("return batch.filter(t=>m.floatBrowser(t)).length===3")
        js("""q('#float-view').dispatchEvent(new f.WheelEvent('wheel',{deltaX:650,deltaY:1,bubbles:true}))""")
        wait(js,"m.floatBrowser(batch[4])&&!m.floatBrowser(batch[0])")
        js("f.close()")
        wait(js,"f.closed&&batch.every(t=>!m.floatBrowser(t))")
        print("PASS automatic transfer limit and viewport changes")
        js("start()")
        wait(js,"q('.float-tile')")
        wait(js,"m.floatBrowser(a)?.browsingContext.id===id0")
        assert js("return stored()===base+'read#later'")
    print("PASS shutdown with page in Float")
    with browser(Path(tmp)/"profile") as js:
        wait(js,"JSON.parse(m.database.data).spaces.some(s=>s.flows.some(f=>f.pages.some(p=>p.url.endsWith('/read#later')&&p.context===1)))")
        print("PASS persisted address and container after relaunch")
