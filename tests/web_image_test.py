from storage_test import browser,demo,wait,run
import tempfile,time,json,threading
from pathlib import Path
from http.server import ThreadingHTTPServer,BaseHTTPRequestHandler

demo.PREFS += 'user_pref("cardbrowser.firstFlight.v1", true);\n'

class Image(BaseHTTPRequestHandler):
 def do_GET(self):
    self.send_response(200)
    self.send_header("Content-Type","text/html")
    self.end_headers()
    self.wfile.write(b'<style>img{position:fixed;inset:0;width:100%;height:100%}</style><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==">')
 def log_message(self,*args):pass
with ThreadingHTTPServer(('127.0.0.1',0),Image) as server, tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    previous=demo.SITES
    demo.SITES=['http://127.0.0.1:'+str(server.server_port)]
    with browser(Path(tmp)) as js:
        time.sleep(1)
        js.call("Marionette:SetContext",value="content")
        js.call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",parameters={"pointerType":"mouse"},actions=[
            dict(type="pointerMove",x=80,y=80),dict(type="pointerDown",button=2),dict(type="pointerUp",button=2)])])
        js.call("Marionette:SetContext",value="chrome")
        time.sleep(.8)
        print(js("""return [document.querySelector('#contentAreaContextMenu').state,window.gContextMenu?.onImage,window.gContextMenu?.onCompletedImage,document.querySelector('#context-saveimage').nextElementSibling.label]"""))
        js("""document.querySelector('#context-saveimage').nextElementSibling.doCommand()""")
        time.sleep(1)
        print(js("""return [m.noteBoxes().map(n=>n.asset?.size),Services.console.getMessageArray().filter(x=>/files.js|ContextMenuChild/.test(x.message)).slice(-3).map(x=>x.message.slice(0,200))]"""))
        assert js("return m.noteBoxes().length===1")
    with browser(Path(tmp)/"drag") as js:
        time.sleep(1)
        actor=Path(demo.EXE).parent/"browser/chrome/browser/content/browser"/(Path(tmp).name+".sys.mjs")
        actor.write_text("""export class DragFixtureChild extends JSWindowActorChild {
          receiveMessage(){Cc["@mozilla.org/widget/dragservice;1"].getService(Ci.nsIDragService).neverAllowSessionIsSynthesizedForTests=true; return true;}
        }""")
        try:
            print(run(js,"""ChromeUtils.registerWindowActor('DragFixture',{child:{esModuleURI:"""+json.dumps('chrome://browser/content/'+actor.name)+"""},
              safeForUntrustedWebProcess:true,messageManagerGroups:['browsers']});
              return await window.gBrowser.selectedBrowser.browsingContext.currentWindowGlobal.getActor('DragFixture').sendQuery('setup')"""))
        finally:
            actor.unlink()
        js("m.restoreCamera({...m.camera(),zoom:.7})")
        wait(js, """(() => {
            const b = gBrowser.selectedBrowser, r = b.getBoundingClientRect();
            return m.camera()?.zoom === .7 && document.elementFromPoint(r.x+80,r.y+80) === b;
        })()""")
        print(js("""const contract='@mozilla.org/widget/dragservice;1';
          const ctl=window.dragTest=Cc[contract].getService(Ci.nsIDragService).getMockDragController();
          Components.manager.QueryInterface(Ci.nsIComponentRegistrar).registerFactory(
            Services.uuid.generateUUID(),'Test drag',contract,{
              createInstance(iid){return ctl.mockDragService.QueryInterface(iid)},
              QueryInterface:ChromeUtils.generateQI(['nsIFactory'])});
          const b=window.gBrowser.selectedBrowser,r=b.getBoundingClientRect();
          window.traceDrag=[];
          const old=m.files.imageDrag;
          m.files.imageDrag=(...args)=>{window.traceDrag.push(!!args[2]);old(...args)};
          for(const type of ['dragover','drop']) window.addEventListener(type,e=>{
            window.traceDrag.push([type,e.target.localName,e.target.id,!!e.dataTransfer.sourceTopWindowContext,e.defaultPrevented])
          },{capture:true,mozSystemGroup:true});
          window.dragStep=(kind,d,target)=>ctl.sendEvent(b.browsingContext,
            Ci.nsIMockDragServiceController[kind],window.mozInnerScreenX+(target?window.innerWidth-60:r.x+d),
            window.mozInnerScreenY+(target?window.innerHeight-60:r.y+d));
          return [r.x,r.y,r.width,r.height,window.innerWidth,window.innerHeight]"""))
        for i,kind in enumerate(['eMouseDown','eMouseMove','eMouseMove','eMouseMove','eDragOver','eDragOver','eDrop']):
            print(kind,js(f"window.dragStep('{kind}',{80+min(i,3)*10},{int(i>=5)});return window.traceDrag"))
            time.sleep(.2)
        time.sleep(.7)
        print(js("return [window.traceDrag,m.noteBoxes().map(n=>[n.title,n.body])]"))
        assert js("return m.noteBoxes().length===1 && m.noteBoxes()[0].body.includes('card:')")
    server.shutdown()
    demo.SITES=previous
