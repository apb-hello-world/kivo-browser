"""Real browser chrome against a disposable profile, including identity changes."""
from pathlib import Path
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from contextlib import ExitStack
from storage_test import browser, demo, wait


with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as temp:
    with browser(Path(temp)) as js:
        # A real press can light-dismiss an auto popover before the click fires.
        def switcher_click():
            x,y=js("""const r=document.querySelector('#workspace-switch').getBoundingClientRect();
                return [Math.floor(r.x+r.width/2),Math.floor(r.y+r.height/2)]""")
            js.call("WebDriver:PerformActions",actions=[dict(type="pointer",id="switcher",
                parameters={"pointerType":"mouse"},actions=[
                    dict(type="pointerMove",duration=0,x=x,y=y,origin="viewport"),
                    dict(type="pointerDown",button=0),dict(type="pointerUp",button=0)])])
        for expected in (True,False,True):
            switcher_click()
            assert js("return !!document.querySelector('#workspace-menu:popover-open')")==expected
        js("document.querySelector('#workspace-switch').click()")
        assert not js("return !!document.querySelector('#workspace-menu:popover-open')")
        wait(js,"!document.querySelector('#workspace-menu')")
        print("PASS workspace switcher opens, closes and reopens",flush=True)
        js("""window.q=s=>document.querySelector(s);
          window.home=m.activeSpace(); window.row=m.current();
          window.menu=()=>q('#workspace-switch').click();
          window.go=(s)=>{const b=q('#workspace-menu '+s);if(!b)throw Error(s);b.click()};
          menu(); go('.manage-containers');go('.new-container');
          window.saveName=name=>{
            q('.container-form input').value=name;
            q('.container-form').requestSubmit()
          };
          go('.container-option[data-key=icon]:last-child');
          go('.container-option[data-key=color]:last-child');
          saveName('Advertising')""")
        wait(js,"m.identities().some(i=>m.contextName(i.userContextId)==='Advertising')")
        js("""window.ads=m.identities().find(i=>m.contextName(i.userContextId)==='Advertising');
          go('.edit-container[data-context="'+ads.userContextId+'"]');
          saveName('Campaigns')""")
        assert js("""const fresh=m.identities().find(i=>i.userContextId===ads.userContextId);
          return m.contextName(ads.userContextId)==='Campaigns' &&
            fresh.icon===ads.icon && fresh.color===ads.color""")
        js("""q('#workspace-menu').hidePopover();m.closeOverview();
          window.original=gBrowser.selectedTab; window.mainID=m.identity(original);
          m.nameCard(original,'Personal page');
          m.newCard(row); window.alt=m.reopen(gBrowser.selectedTab,ads.userContextId);
          window.other=m.make("Special"); other.context=2; home.flows.push(other);
          m.newCard(other); window.extra=gBrowser.selectedTab;
          gBrowser.selectedTab=original; m.save();
          window.pages=()=>home.flows.flatMap(f=>f.tabs);
          window.ids=pages().map(t=>m.identity(t)); window.destination=id=>{
            go('#space-context');go('.field-list:not([hidden]) [data-value="'+id+'"]');
          };
          menu(); go('.workspace-settings');destination(1)""")
        assert js("return m.context(alt)===ads.userContextId && m.explicitContext(alt) && m.context(extra)===2")
        js("go('.change-container button')")
        assert js("return !home.context && m.context(original)===0 && original.isConnected")
        js("destination(1); go('.confirm-container')")
        wait(js,"home.context===1 && m.context(gBrowser.selectedTab)===1")
        assert js("""return ids.join()===pages().map(t=>m.identity(t)).join() &&
          m.identity(gBrowser.selectedTab)===mainID && m.cardName(gBrowser.selectedTab)==='Personal page' &&
          alt.isConnected && extra.isConnected && m.context(alt)===ads.userContextId && m.context(extra)===2""")
        js("""destination(ads.userContextId);go('.confirm-container');
          destination(0);go('.confirm-container');""")
        assert js("return m.context(gBrowser.selectedTab)===0 && alt.isConnected && m.context(alt)===ads.userContextId")
        js("""q('#workspace-menu').hidePopover(); m.save()""")
        print("PASS container creation, styling, rename, cancel, workspace, Flow and card precedence")
    with browser(Path(temp)) as js:
        assert js("""const pages=m.activeSpace().flows.flatMap(f=>f.tabs);
          return pages.some(t=>m.explicitContext(t)&&m.contextName(m.context(t))==='Campaigns') &&
            pages.some(t=>!m.context(t)&&m.cardName(t)==='Personal page') &&
            pages.some(t=>m.find(t).context===2&&m.context(t)===2)""")
        print("PASS restored container overrides after restart")


class Accounts(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.end_headers()
        self.wfile.write(b"""<script>
          document.title=(document.cookie || "empty") + "/" + (localStorage.account || "empty");
        </script>""")

    def log_message(self, *args):
        pass


demo.PREFS += 'user_pref("cardbrowser.float.external", false);\n'
with ThreadingHTTPServer(("127.0.0.1", 0), Accounts) as server, ExitStack() as cleanup, \
        tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as temp:
    Thread(target=server.serve_forever, daemon=True).start()
    cleanup.callback(server.shutdown)
    with browser(Path(temp), urls=[f"http://127.0.0.1:{server.server_port}/"]) as js:
        def login(account):
            js.call("Marionette:SetContext", value="content")
            for handle in js.call("WebDriver:GetWindowHandles"):
                js.call("WebDriver:SwitchToWindow", handle=handle)
                if js("return location.hostname==='127.0.0.1'"):
                    break
            else:
                raise AssertionError("Missing loopback card")
            js(f"document.cookie='session={account}; Path=/'; localStorage.account='{account}'")
            js.call("Marionette:SetContext", value="chrome")

        def change(number, expected):
            js(f"""m.closeOverview(); document.querySelector('#workspace-switch').click();
              document.querySelector('.workspace-settings').click();
              document.querySelector('#space-context').click();
              document.querySelector('.field-list:not([hidden]) button[data-value="{number}"]').click();
              document.querySelector('.confirm-container').click();
              document.querySelector('#workspace-menu').hidePopover()""")
            wait(js, f"m.context(gBrowser.selectedTab)==={number} && gBrowser.selectedBrowser.contentTitle==='{expected}'")
            assert js("return !gBrowser.selectedBrowser.canGoBack")

        wait(js, "gBrowser.selectedBrowser.contentTitle==='empty/empty'")
        login("personal")
        change(1, "empty/empty")
        login("work")
        change(0, "session=personal/personal")
        change(1, "session=work/work")
        print("PASS real cookie and local storage isolation when switching in both directions")
