"""Restart a small maximized card with HTTP-only session and persistent cookies."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import tempfile, threading, time
from storage_test import browser, demo, wait

class Site(BaseHTTPRequestHandler):
    seed = True
    restored = []
    def do_GET(self):
        cookies = self.headers.get("Cookie", "")
        if not self.seed and self.path == "/1":
            self.restored.append(self.path)
        title = "seed" if self.seed else str([key+"=ok" in cookies for key in ("session","persistent")])
        self.send_response(200)
        # The initial HTML predates sign-in. A history cache hit would show
        # "seed" again even though the session and persistent cookies exist.
        self.send_header("Cache-Control","private, max-age=0")
        self.send_header("Content-Type","text/html")
        if self.seed:
            self.send_header("Set-Cookie","session=ok; HttpOnly; Path=/; SameSite=Lax")
            self.send_header("Set-Cookie","persistent=ok; HttpOnly; Path=/; Max-Age=3600; SameSite=Lax")
        self.end_headers()
        self.wfile.write(f"<title>{title}</title><body style='height:5000px'>Feed".encode())
    def log_message(self,*args): pass

demo.PREFS += 'user_pref("cardbrowser.navigation.behavior","Always open");\n'
with ThreadingHTTPServer(("127.0.0.1",0),Site) as server, tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    demo.SITES=[f"http://127.0.0.1:{server.server_port}/{i}" for i in range(3)]
    try:
        with browser(Path(tmp)) as js:
            js("""m.closeOverview();m.organize();const t=m.flows[0].tabs[1];
              m.sizeCard(t,490,320);m.coordinates.get(t).y=-1408;m.save();
              m.focusCard(t,true)""")
            wait(js,"m.isFitted(gBrowser.selectedTab) && gBrowser.selectedBrowser.contentTitle==='seed'")
            js.call("Marionette:SetContext",value="content")
            js.call("WebDriver:ExecuteScript",script="window.scrollTo(0, 850)",args=[])
            js.call("Marionette:SetContext",value="chrome")
            time.sleep(.8)
        Site.seed=False
        with browser(Path(tmp)) as js:
            wait(js,"gBrowser.selectedBrowser.contentTitle.startsWith('[')")
            time.sleep(.6)
            result=js("""const t=gBrowser.selectedTab,d=gBrowser.tabpanels.getBoundingClientRect(),
              b=t.linkedBrowser.getBoundingClientRect();
              const panel=document.querySelector('.live-card[data-current]').getBoundingClientRect();
              return [t.linkedBrowser.contentTitle,m.isFitted(t),m.widths.get(t),
                b.left-d.left,d.right-b.right,d.bottom-b.bottom,panel.top-d.top,d.bottom-panel.bottom]""")
            print("cookies, fitted, saved width, insets",result)
            assert result[0]=="[True, True]"
            assert Site.restored==["/1"], Site.restored
            assert result[1] and result[2]==490 and all(-1<=v<35 for v in result[3:])
    finally:
        server.shutdown()
