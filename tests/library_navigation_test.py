"""Library command history and download lifecycle, using disposable files only."""
import base64
import json
import os
import tempfile
import threading
from contextlib import ExitStack
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from storage_test import browser, demo, run, wait


class Page(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type","application/octet-stream" if self.path.endswith(".bin") else "text/html")
        body=b'<a href="/second" style="position:fixed;inset:0">Next</a>' if self.path=="/first" else b"test"
        self.send_header("Content-Length",str(len(body)))
        self.end_headers()
        self.wfile.write(body)


demo.PREFS+='user_pref("cardbrowser.firstFlight.v1",true);\nuser_pref("cardbrowser.navigation.behavior","Always open");\n'
with ExitStack() as cleanup:
    root=Path(cleanup.enter_context(tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True)))
    server=cleanup.enter_context(ThreadingHTTPServer(("127.0.0.1",0),Page))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    cleanup.callback(server.shutdown)
    base="http://127.0.0.1:%d/" % server.server_port
    demo.SITES=[base+"first"]
    setup="""window.q=s=>document.querySelector(s);m.closeOverview();
      window.go=command=>window.HandleAppCommandEvent({command,stopPropagation(){},preventDefault(){}});
      window.entry=key=>[...document.querySelectorAll('.kl-entry')].find(x=>x.libraryEntry.key===key);
      window.row=name=>[...document.querySelectorAll('.kl-box')].find(x=>x.querySelector('strong')?.textContent===name+'.bin');
      window.heading=()=>q('#kivo-library h1')?.textContent;
      window.openButton=box=>box?.querySelector('[title="Open file"]:not([hidden])');
      const {Integration}=ChromeUtils.importESModule('resource://gre/modules/Integration.sys.mjs');
      window.opened=[];
      Integration.downloads.register(base=>Object.assign(Object.create(base),{
        async launchDownload(d){opened.push(PathUtils.filename(d.target.path));}
      }));"""
    with browser(root/"profile") as js:
        js(setup+"m.jumpCard(gBrowser.selectedTab)")
        wait(js,"!gBrowser.selectedTab.hasAttribute('busy') && gBrowser.selectedBrowser.currentURI.spec.endsWith('/first')")
        js.call("Marionette:SetContext",value="content")
        js.call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",parameters={"pointerType":"mouse"},
            actions=[dict(type="pointerMove",x=100,y=100,duration=0),dict(type="pointerDown",button=0),dict(type="pointerUp",button=0)])])
        js.call("Marionette:SetContext",value="chrome")
        wait(js,"gBrowser.selectedBrowser.currentURI.spec.endsWith('/second') && !gBrowser.selectedTab.hasAttribute('busy')")
        wait(js,"gBrowser.selectedBrowser.canGoBack")
        for name in ["keep","both","list","open"]:
            run(js,"""const {Downloads}=ChromeUtils.importESModule('resource://gre/modules/Downloads.sys.mjs');
              const d=await Downloads.createDownload({source:SOURCE,target:TARGET});
              await (await Downloads.getList(Downloads.PUBLIC)).add(d);await d.start();"""
              .replace("SOURCE",json.dumps(base+name+".bin")).replace("TARGET",json.dumps(str(root/(name+".bin")))))
        wait(js,"openButton(q('.kl-notice.kl-delivery'))")
        js("""const notice=q('.kl-notice.kl-delivery');
          window.expected=notice.querySelector('.kl-link').textContent; openButton(notice).click()""")
        wait(js,"opened.length===1 && expected.includes(opened[0])")
        js("q('.kl-notice .kl-link').click()")
        wait(js,"heading()==='Downloads' && row('keep')")
        wait(js,"openButton(row('keep'))")
        js("openButton(row('keep')).click()")
        wait(js,"opened.length===2 && opened[1]==='keep.bin'")
        assert not js("return !!q('dialog[open]')")
        js("go('Forward');go('Back')")
        wait(js,"!m.library.active")
        assert js("return gBrowser.selectedBrowser.currentURI.spec.endsWith('/second')")
        js("go('Forward')")
        wait(js,"heading()==='Downloads'")
        js("""entry('Bookmarks').click();q('.kl-search').value='mozilla';
          q('.kl-search').dispatchEvent(new window.Event('input'));entry('Received').click();go('Back')""")
        wait(js,"heading()==='Bookmarks' && q('.kl-search').value==='mozilla'")
        js("go('Forward')")
        wait(js,"heading()==='Received'")
        js("go('Back');entry('Downloads').click();go('Forward')")
        wait(js,"heading()==='Downloads' && row('list')")
        def alt(key):
            js.call("WebDriver:PerformActions",actions=[dict(type="key",id="history",actions=[
                dict(type="keyDown",value="\ue00a"),dict(type="keyDown",value=key),
                dict(type="keyUp",value=key),dict(type="keyUp",value="\ue00a")])])
        alt("\ue012")
        wait(js,"heading()==='Bookmarks'")
        alt("\ue014")
        wait(js,"heading()==='Downloads'")
        print("PASS notification, Cards, mouse and keyboard history, search restore and forward branching")
        js("""row('list').querySelector('[title="Remove from list"]').click()""")
        wait(js,"!row('list')")
        assert (root/"list.bin").read_bytes()==b"test"
        for name in ["keep","both"]:
            js("""row('NAME').querySelector('[title="Delete file…"]').click()""".replace("NAME",name))
            assert js("""const check=q('#library-form input[type=checkbox]');
              const r=check.getBoundingClientRect(),label=check.labels[0].getBoundingClientRect();
              return !check.checked && r.width===17 && r.height===17 &&
                r.left-label.left<16 && Math.abs(r.y+r.height/2-label.y-label.height/2)<1""")
            if name=="keep" and os.getenv("KIVO_SHOTS"):
                shot=js.call("WebDriver:TakeScreenshot",full=False)["value"]
                Path("dist/download-checkbox.png").write_bytes(base64.b64decode(shot))
            if name=="both":
                js("q('#library-form input[type=checkbox]').labels[0].click()")
                assert js("return q('#library-form input[type=checkbox]').checked")
            js("q('#library-form .kl-primary').click()")
            wait(js,"!q('#library-form') || q('.kl-error')")
            assert not js("return q('.kl-error')?.textContent"),js("return q('.kl-error')?.textContent")
            assert not (root/(name+".bin")).exists()
        wait(js,"!row('both') && row('keep')?.textContent.includes('File deleted')")
        js("for(let i=0;i<8&&m.library.active;i++)go('Back');go('Back')")
        wait(js,"gBrowser.selectedBrowser.currentURI.spec.endsWith('/first')")
        print("PASS web history resumes on Cards, list-only, file-only and combined removal")
    with browser(root/"profile",purge=False) as js:
        js(setup+"m.library.open('Downloads')")
        wait(js,"row('keep')?.textContent.includes('File deleted')")
        assert not js("return !!openButton(row('keep'))")
        wait(js,"openButton(row('open'))")
        js("openButton(row('open')).click()")
        wait(js,"opened.length===1 && opened[0]==='open.bin'")
        print("PASS Open from notification, Downloads and restored history, hidden for deleted files")
        assert js("""return !row('both')&&!row('list')&&typeof window.DownloadURL==='function'&&
          !row('keep').querySelector('[title="Download again"]').hidden""")
        directory=root/"redownload"
        directory.mkdir()
        js("""const dir=Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
          dir.initWithPath(DIRECTORY);
          Services.prefs.setComplexValue("browser.download.dir",Ci.nsIFile,dir);
          Services.prefs.setIntPref("browser.download.folderList",2);
          Services.prefs.setBoolPref("browser.download.useDownloadDir",true);""".replace("DIRECTORY",json.dumps(str(directory))))
        assert run(js,"""const {Downloads}=ChromeUtils.importESModule('resource://gre/modules/Downloads.sys.mjs');
            return await Downloads.getPreferredDownloadsDirectory();""")==str(directory)
        js("""row('keep').querySelector('[title="Download again"]').click()""")
        wait(js,"row('keep')?.textContent.includes('Completed')")
        assert (directory/"keep.bin").read_bytes()==b"test"
        print("PASS download record survived restart and downloaded again into test folder")
