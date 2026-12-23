"""Kivo public download UI and real page context menus in a throwaway profile."""
import tempfile
import threading
import contextlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from storage_test import browser, demo, run, wait


class Page(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        if self.path=="/download":
            self.send_header("Content-Type","application/octet-stream")
            self.send_header("Content-Length","4")
            self.end_headers()
            self.wfile.write(b'test')
            return
        self.send_header("Content-Type","text/html")
        self.end_headers()
        self.wfile.write(b'<a style="position:fixed;inset:0" href="/target">Open</a>')


demo.PREFS+='user_pref("cardbrowser.navigation.behavior","Always open");\nuser_pref("privacy.userContext.enabled",true);\n'
with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp, ThreadingHTTPServer(("127.0.0.1",0),Page) as server:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    with contextlib.ExitStack() as cleanup:
        cleanup.callback(server.shutdown)
        demo.SITES=["http://127.0.0.1:%d/" % server.server_port]
        js=cleanup.enter_context(browser(Path(tmp)/"profile"))
        js("""window.q=s=>document.querySelector(s);m.closeOverview();m.jumpCard(gBrowser.selectedTab);
           window.popups=0;window.addEventListener('popupshowing',e=>{if(e.target.id==='downloadsPanel')window.popups++;})""")
        wait(js,"m.library.handlesDownloads && !gBrowser.selectedTab.hasAttribute('busy')")
        assert js("return !q('#downloads-button')?.getBoundingClientRect().width")

        def block(name):
            run(js,"""const {Downloads}=ChromeUtils.importESModule('resource://gre/modules/Downloads.sys.mjs');
              window.dl=await Downloads.createDownload({source:gBrowser.selectedBrowser.currentURI.spec+"download",
                target:{path:PathUtils.join(PathUtils.profileDir,'NAME.txt'),partFilePath:PathUtils.join(PathUtils.profileDir,'NAME.txt.part')},tryToKeepPartialData:true,hasBlockedData:true,saver:'copy',
                errorObj:{becauseBlockedByReputationCheck:true,reputationCheckVerdict:'Insecure'}});
              await (await Downloads.getList(Downloads.PUBLIC)).add(dl);""".replace("NAME",name))
            wait(js,"q('.kl-notice.kl-blocked')")
            assert not js("""return !!q('.kl-blocked [title="Open file"]')""")

        block("allow")
        js("""window.originalNotice=q('.kl-notice');q('.kl-notice [title="Allow download"]').click()""")
        wait(js,"dl.succeeded || dl.error")
        assert js("return dl.succeeded"), js("return [dl.error.message,dl.error.becauseTargetFailed,originalNotice.textContent]")
        wait(js,"dl.succeeded && originalNotice.textContent.includes('Download complete')")
        assert js("return originalNotice.isConnected && !originalNotice.classList.contains('kl-timed')")
        block("remove")
        js("""q('.kl-notice [title="Remove file"]').click()""")
        wait(js,"!q('.kl-notice.kl-blocked')")
        assert js("return !popups && originalNotice.isConnected")
        js("Services.prefs.setBoolPref('browser.safebrowsing.allowOverride',false)")
        block("policy")
        assert not js("""return !!q('.kl-blocked [title="Allow download"]')""")
        js("""q('.kl-blocked [title="Remove file"]').click()""")
        wait(js,"!q('.kl-notice.kl-blocked')")
        js("BrowserCommands.downloadsUI()")
        wait(js,"q('#kivo-library h1')?.textContent==='Downloads'")
        js("q('.kl-tabs button').click()")
        print("PASS Gecko blocked file approval, completion, removal and Downloads shortcut")

        def menu(command):
            js.call("Marionette:SetContext",value="content")
            js.call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",
                parameters={"pointerType":"mouse"},actions=[
                    dict(type="pointerMove",x=100,y=100,duration=0),
                    dict(type="pointerDown",button=2),dict(type="pointerUp",button=2)])])
            js.call("Marionette:SetContext",value="chrome")
            wait(js,"q('#contentAreaContextMenu').state==='open'")
            assert js("""return ['openlinkminiwindow','use-mini-window','openlinkinsplitview','sendlinktodevice',
              'sendpagetodevice'].every(id=>q('#context-'+id).hidden) && !q('#kivo-split-link').hidden""")
            if command=="container":
                js("""const menu=q('#context-openlinkinusercontext-menu');
                  if(menu.hidden)throw Error('Container menu hidden');
                  window.gContextMenu.createContainerMenu({target:menu.menupopup});
                  const entry=menu.querySelector('menuitem[data-usercontextid]');
                  window.chosen=Number(entry.getAttribute('data-usercontextid'));
                  entry.doCommand();q('#contentAreaContextMenu').hidePopup()""")
                return
            js("q('#kivo-"+command+"-link').doCommand();q('#contentAreaContextMenu').hidePopup()")

        js("window.sourceCard=gBrowser.selectedTab")
        menu("container")
        wait(js,"window.chosen && Array.from(gBrowser.tabs).some(t=>m.find(t)&&m.context(t)===window.chosen)")
        js("m.jumpCard(window.sourceCard)")
        wait(js,"gBrowser.selectedTab===window.sourceCard")
        print("PASS open a card in the selected Gecko container")
        menu("float")
        wait(js,"m.floatWindow?.document.getElementById('float-close') && m.floatWindow.gBrowser.selectedBrowser.currentURI.spec.endsWith('/target')")
        assert js("return gBrowser.selectedTab===window.sourceCard && !m.peek")
        js("m.floatWindow.document.getElementById('float-close').click()")
        wait(js,"m.floatWindow.closed")
        print("PASS Float link opens separately and leaves its source card intact")
        menu("peek")
        wait(js,"m.peek && gBrowser.selectedBrowser.currentURI.spec.endsWith('/target')")
        js("q('#peek-close').click()")
        wait(js,"!m.peek && gBrowser.selectedBrowser.currentURI.spec.endsWith('/')")
        menu("split")
        wait(js,"m.members(gBrowser.selectedTab).length===2 && !gBrowser.selectedTab.splitview")
        assert js("return !m.peek && originalNotice.isConnected")
        js("""const el=gBrowser.selectedBrowser,r=el.getBoundingClientRect();
          el.dispatchEvent(new window.WheelEvent("wheel",{bubbles:true,cancelable:true,
            clientX:r.x+r.width/2,clientY:r.y+r.height/2,altKey:true,deltaY:200}))""")
        wait(js,"m.camera().zoom<1 && m.members(gBrowser.selectedTab).length===2")
        print("PASS page menu opens Peek, creates Kivo split card and zooms out to canvas")
