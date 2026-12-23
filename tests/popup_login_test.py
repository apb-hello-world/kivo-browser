"""A real web popup, redirect and return to a pinned opener in a disposable profile."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import json, tempfile, threading, time
from storage_test import browser, demo, run, wait

def pin_test_action(js, path):
    addon = path / "panel-test"
    addon.mkdir()
    (addon / "manifest.json").write_text(json.dumps({
        "manifest_version": 2, "name": "Panel test", "version": "1",
        "browser_action": {"default_popup": "panel.html"}
    }))
    (addon / "panel.html").write_text('<body style="width:240px;height:180px">Panel</body>')
    run(js, """const {AddonManager}=ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
        const f=Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile);
        f.initWithPath(""" + json.dumps(str(addon)) + """);
        const addon=await AddonManager.installTemporaryAddon(f);
        window.testWidget=addon.id.toLowerCase().replace(/[^a-z0-9_-]/g,'_')+'-browser-action';
        window.CustomizableUI.addWidgetToArea(testWidget,'nav-bar');""")

def check_action(js):
    wait(js, "document.getElementById(testWidget)?.querySelector('toolbarbutton')?.clientWidth")
    x,y,hit=js("""const b=document.getElementById(testWidget).querySelector('toolbarbutton');
        const r=b.getBoundingClientRect(), x=Math.floor(r.x+r.width/2), y=Math.floor(r.y+r.height/2);
        return [x,y,document.elementFromPoint(x,y)?.closest('toolbarbutton')===b]""")
    assert hit, "Pinned extension button obscured"
    js.call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",parameters={"pointerType":"mouse"},actions=[
        dict(type="pointerMove",x=x,y=y),dict(type="pointerDown",button=0),dict(type="pointerUp",button=0)])])
    wait(js, """Array.from(document.querySelectorAll('#customizationui-widget-panel[panelopen] browser'))
        .some(b=>b.clientWidth>=240 && b.clientHeight>=180 && b.currentURI.scheme==='moz-extension')""")
    js("document.getElementById('customizationui-widget-panel').hidePopup()")
    wait(js,"!document.querySelector('#customizationui-widget-panel[panelopen]')")

class Site(BaseHTTPRequestHandler):
    def do_GET(self):
        page = {
            "/": """<button style="position:fixed;inset:0" onclick="window.open('/loading','login','popup,width=600,height=700')">Login</button>
              <script>onmessage=e=>document.title=e.data</script>""",
            "/loading": """<script>setTimeout(()=>location.replace('http://127.0.0.1:%d/auth'),300)</script>""" % auth.server_port,
            "/auth": """<title>Auth popup</title><script>opener.postMessage('callback received','*')</script>"""
        }.get(self.path, "")
        self.send_response(200)
        self.send_header("Content-Type","text/html")
        self.end_headers()
        self.wfile.write(page.encode())
    def log_message(self,*args): pass

with ThreadingHTTPServer(('127.0.0.1',0),Site) as site, ThreadingHTTPServer(('127.0.0.1',0),Site) as auth, tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    for server in (site,auth):
        threading.Thread(target=server.serve_forever,daemon=True).start()
    demo.SITES=[f"http://127.0.0.1:{site.server_port}/"]
    # Model a returning user so the first-run tour cannot cover the toolbar.
    demo.PREFS += 'user_pref("cardbrowser.firstFlight.v1",true);\n'
    with browser(Path(tmp)) as js:
        js("window.resizeTo(1400,900)")
        pin_test_action(js, Path(tmp))
        js("m.closeOverview();m.togglePin(gBrowser.selectedTab);m.focusCard(gBrowser.selectedTab,true)")
        wait(js,"m.isFitted(gBrowser.selectedTab) && !gBrowser.selectedBrowser.webProgress.isLoadingDocument")
        time.sleep(.6)
        js.call("Marionette:SetContext",value="content")
        js.call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",parameters={"pointerType":"mouse"},actions=[
            dict(type="pointerMove",x=80,y=80),dict(type="pointerDown",button=0),dict(type="pointerUp",button=0)])])
        js.call("Marionette:SetContext",value="chrome")
        wait(js,"Array.from(Services.wm.getEnumerator('navigator:browser')).some(w=>w!==window && w.gBrowserInit?.delayedStartupFinished && w.gBrowser.currentURI.spec.endsWith('/auth'))")
        wait(js,"gBrowser.selectedBrowser.contentTitle==='callback received'")
        assert js("""const w=Array.from(Services.wm.getEnumerator('navigator:browser')).find(w=>w!==window);
          return !w.CardFlows && !w.document.querySelector('#fly,#pins-sidebar') &&
            w.gBrowser.tabs.length===1 && w.gBrowser.selectedBrowser.clientWidth>300 &&
            gBrowser.tabs.length===1 && !m.peek;""")
        print("PASS pinned opener, native web popup, cross-origin redirect and callback")
        js("Array.from(Services.wm.getEnumerator('navigator:browser')).find(w=>w!==window).close();window.focus()")
        wait(js,"Array.from(Services.wm.getEnumerator('navigator:browser')).length===1")
        check_action(js)
        js("m.openOverview()")
        wait(js,"document.getElementById('fly')")
        check_action(js)
        print("PASS pinned extension panel after sign-in popup on canvas and in Flows")
    for server in (site,auth): server.shutdown()
