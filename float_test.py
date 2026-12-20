"""Preview 40. Exercise real chrome in an isolated profile with a loopback page."""
import base64
import tempfile
import threading
import time
import json
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from storage_test import demo, browser, wait

class Site(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type","text/html")
        self.end_headers()
        self.wfile.write(b"<title>Float fixture</title><input>")

demo.PREFS+='user_pref("cardbrowser.firstFlight.v1",true);\n'
with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp, ThreadingHTTPServer(("127.0.0.1",0),Site) as server:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    base="http://127.0.0.1:%d/"%server.server_port
    demo.SITES=[base]
    with browser(Path(tmp)/"profile") as js:
        try:
            js("""m.closeOverview();window.count=gBrowser.tabs.length;window.flow=m.current();
                document.getElementById('kivo-float').click();window.f=m.floatWindow;
                window.qf=s=>f.document.querySelector(s);""")
            wait(js,"qf('#float-keep') && !f.gURLBar.readOnly")
            time.sleep(.4)
            print(js("""return [f.outerWidth,f.outerHeight,f.gURLBar.focused,f.gURLBar.inputField.readOnly,
                ...['#float-grip','#urlbar','#urlbar .urlbar-background','#urlbar-input','#float-keep','#float-close','#navigator-toolbox'].map(s=>{
                  let r=qf(s).getBoundingClientRect();return [r.x,r.y,r.width,r.height]})]"""))
            js("""window.centered=()=>{
                const nav=qf('#nav-bar').getBoundingClientRect();
                return ['#urlbar .urlbar-background','#float-keep','#float-close'].every(s=>{
                    const box=qf(s).getBoundingClientRect();
                    return box.height===32 && Math.abs((box.top-nav.top)-(nav.bottom-box.bottom))<1;
                }) && qf('#float-keep').getBoundingClientRect().left-qf('#urlbar').getBoundingClientRect().right<24;
            }""")
            assert js("return centered()")
            assert js("return qf('#float-welcome').clientWidth>0 && f.gURLBar.focused")
            assert js("""return !f.CardFlows && f.document.documentElement.hasAttribute('mini-window')
              && gBrowser.tabs.length===count && qf('#float-keep').disabled && !f.gURLBar.inputField.readOnly""")
            assert js("return f.outerWidth===Math.min(960,screen.availWidth-32) && f.outerHeight===Math.min(720,screen.availHeight-32)")
            if js("return f.outerWidth>=700"):
                original=js.call("WebDriver:GetWindowHandle")["value"]
                handles=js.call("WebDriver:GetWindowHandles")
                target=next(x for x in handles if x!=original)
                js.call("WebDriver:SwitchToWindow",handle=target)
                (demo.ROOT/"dist/float-preview.png").write_bytes(base64.b64decode(js.call("WebDriver:TakeScreenshot",full=False)["value"]))
                js.call("WebDriver:SwitchToWindow",handle=original)
            js("f.gURLBar.value="+json.dumps(base+"keep")+";f.gURLBar.handleCommand()")
            wait(js,"f.gBrowser.selectedBrowser.contentTitle==='Float fixture' && !qf('#float-keep').disabled")
            assert js("return !qf('#float-welcome') && centered()")
            js("window.bc=f.gBrowser.selectedBrowser.browsingContext.id;qf('#float-keep').click()")
            wait(js,"f.closed && gBrowser.tabs.length===count+1 && m.find(gBrowser.selectedTab)===flow")
            assert js("return gBrowser.selectedBrowser.browsingContext.id===bc")
            print("PASS Keep adopts the live browser in the originating flow")
            js("m.openFloat("+json.dumps(base+"dismiss")+");window.f=m.floatWindow")
            wait(js,"qf('#float-close') && f.gBrowser.selectedBrowser.contentTitle==='Float fixture'")
            js("m.openFloat("+json.dumps(base+"again")+")")
            wait(js,"f===m.floatWindow && f.gBrowser.selectedBrowser.currentURI.pathQueryRef==='/again'")
            js("f.dispatchEvent(new f.KeyboardEvent('keydown',{key:'Escape'}))")
            wait(js,"f.closed && gBrowser.tabs.length===count+1")
            print("PASS dismiss without creating a card")
        except Exception:
            print(js("""return [!!m?.floatWindow,window.f?.gURLBar?.readOnly,Services.console.getMessageArray().filter(x=>/float|TypeError|ReferenceError|NS_ERROR/i.test(x.message)).slice(-7).map(x=>x.message.slice(0,220))]"""))
            server.shutdown()
            raise
    server.shutdown()
