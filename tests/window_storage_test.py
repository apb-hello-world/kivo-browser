"""Count real page requests and verify cross-window navigation and isolated recovery."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from pathlib import Path
from storage_test import browser, wait, run, demo
import time, tempfile

requests=[]
class Page(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path.startswith('/test'):requests.append(self.path)
        self.send_response(200)
        self.send_header("Cache-Control","no-store")
        self.end_headers()
        self.wfile.write(("<title>"+self.path+"</title>").encode())
    def log_message(self,*args):pass

with ThreadingHTTPServer(('127.0.0.1',0),Page) as server, tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    Thread(target=server.serve_forever,daemon=True).start()
    base='http://127.0.0.1:'+str(server.server_port)+'/test'
    demo.SITES=[base+'A',base+'C',base+'D']
    with browser(Path(tmp)) as js:
        wait(js,"m.flows[0].tabs.every(t=>!t.hasAttribute('busy'))")
        time.sleep(.8)
        print("initial requests",requests)
        requests.clear()
        js("window.two=window.OpenBrowserWindow()")
        wait(js,"window.two?.CardFlows?.storageReady")
        time.sleep(.7)
        assert not requests,requests
        print("before activation",js("return [m.flows[0].tabs.map(t=>t.linkedBrowser.currentURI.spec),JSON.parse(m.database.data).spaces[0].flows[0].pages.map(p=>p.url),window.two.CardFlows.flows[0].tabs.map(t=>t.linkedBrowser.currentURI.spec)]"))
        def enter_from_flows(name,index):
            js(f"const w=window.{name},index={index};"+"""
                const target=w.CardFlows.flows[0].tabs[index];
                const tile=[...w.document.querySelectorAll('#fly .tile')].find(t=>t.tab===target);
                const r=tile.getBoundingClientRect();
                tile.dispatchEvent(new w.WheelEvent('wheel',{bubbles:true,cancelable:true,altKey:true,
                    deltaY:-120,clientX:r.x+r.width/2,clientY:r.y+r.height/2}))""")
        enter_from_flows('two',0)
        time.sleep(1)
        print("after activation",requests,js("return [window.two.gBrowser.currentURI.spec,window.two.CardFlows.storageError,window.two.gBrowser.selectedTab.hasAttribute('busy'),Services.console.getMessageArray().filter(x=>/kivo-storage|flows.js|lazy browser/i.test(x.message)).slice(-3).map(x=>x.message.slice(0,240))]"))
        assert js("""const w=window.two,o=w.CardFlows;
          return w.gBrowser.selectedTab===o.flows[0].tabs[0] && o.camera().zoom===.1 &&
            !w.document.querySelector('#fly') && w.gBrowser.tabs.length===3""")
        wait(js,"window.two.gBrowser.currentURI.spec.endsWith('/testA') && !window.two.gBrowser.selectedTab.hasAttribute('busy')")
        js("""const w=window.two;
          w.gBrowser.tabpanels.dispatchEvent(new w.WheelEvent('wheel',{bubbles:true,cancelable:true,
            altKey:true,deltaY:120,clientX:400,clientY:300}))""")
        wait(js,"window.two.CardFlows.camera().zoom < .1 && window.two.document.querySelectorAll('.map-tile').length===3")
        print("Alt+wheel entered the requested card and zoomed back out")
        assert requests==['/testA'],requests
        print("zero extra requests until activation, one afterwards")
        js("""const b=window.two.gBrowser.selectedBrowser;
        b.loadURI(Services.io.newURI('"""+base+"""B'),{triggeringPrincipal:Services.scriptSecurityManager.createNullPrincipal({})})""")
        wait(js,"JSON.parse(m.database.data).spaces[0].flows[0].pages[0].url.endsWith('/testB')")
        assert js("return m.flows[0].tabs[0].linkedBrowser.currentURI.spec.endsWith('/testA')")
        js("""m.coordinates.set(m.flows[0].tabs[0],{x:778,y:642});m.save();
        m.newNote(null,m.flows[0].tabs[0]);document.querySelector('#note-editor').close()""")
        wait(js,"window.two.CardFlows.noteBoxes().length===1 && window.two.CardFlows.coordinates.get(window.two.CardFlows.flows[0].tabs[0])?.x===778")
        js("window.two.close()")
        time.sleep(.6)
        js("window.three=window.OpenBrowserWindow()")
        wait(js,"window.three?.CardFlows?.storageReady")
        assert js("return window.three.CardFlows.flows[0].tabs[0].linkedBrowser.currentURI.spec.endsWith('/testB')")
        print("independent views, latest URL, note and move OK")
        time.sleep(.7)
        requests.clear()
        enter_from_flows('three',1)
        wait(js,"window.three.gBrowser.currentURI.spec.endsWith('/testC') && !window.three.document.querySelector('#fly')")
        assert requests==['/testC'],requests
        assert js("return window.three.CardFlows.camera().zoom===.1")
        print("Alt+wheel over a non-default card loaded just that page")
        js("window.three.close()")
        time.sleep(.4)
        run(js,"await m.database.snapshot()")
        js("m.activeSpace().name='Keep recent';m.save()")
        time.sleep(.5)
        run(js,"const f=(await m.database.snapshots())[0];await m.database.recover(await IOUtils.readUTF8(f))")
        assert js("return m.spaces.length===2 && m.spaces[1].localOnly && m.spaces[0].name==='Keep recent'")
        print("snapshot isolation OK")
    server.shutdown()
