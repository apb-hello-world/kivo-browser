"""Preview 34: independent local sessions and an encrypted three-profile handoff."""
import json
import os
import sys
import tempfile
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from storage_test import browser, demo, run, wait


class Page(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.end_headers()
        self.wfile.write(("<title>" + self.path + "</title>").encode())

    def log_message(self, *args):
        pass


def sync(js, expression="m.folderSync.sync()"):
    assert run(js, "return await " + expression), js("return [m.folderSync.status,m.folderSync.review]")


def page(js, key):
    return js("return JSON.parse(m.database.data).spaces.flatMap(w=>w.flows.flatMap(f=>f.pages)).find(p=>p.id===" + json.dumps(key) + ")")


def select(js, key):
    js("window.subject=m.spaces.flatMap(w=>w.flows.flatMap(f=>f.tabs)).find(t=>m.identity(t)===" + json.dumps(key) + ");m.jumpCard(window.subject)")
    wait(js, "window.subject.selected && !window.subject.hasAttribute('pending')")


def navigate(js, key, url):
    select(js, key)
    js("window.subject.linkedBrowser.loadURI(Services.io.newURI("+json.dumps(url)+"),{triggeringPrincipal:Services.scriptSecurityManager.createNullPrincipal({})})")
    wait(js, "window.subject.linkedBrowser.currentURI.spec===" + json.dumps(url) + " && !window.subject.hasAttribute('busy')")
    time.sleep(.2)
    assert page(js, key)["url"] == url, page(js, key)


def menu(js, action):
    wait(js, "document.querySelector('.live-card[data-current] .card-strip')")
    js("""document.querySelector('.live-card[data-current] .card-strip')
      .dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:190,clientY:120}))""")
    js("document.querySelector('#card-menu:popover-open [data-action=settings]').click()")
    wait(js, "document.querySelector('#card-menu:popover-open [data-action="+action+"]:enabled')")
    js("document.querySelector('#card-menu:popover-open [data-action="+action+"]').click()")


with ThreadingHTTPServer(("127.0.0.1",0),Page) as server, tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    Thread(target=server.serve_forever,daemon=True).start()
    base="http://127.0.0.1:"+str(server.server_port)+"/"
    demo.SITES=[base+"home",base+"project",base+"other"]
    root=Path(tmp)
    folder=root/"Shared"
    folder.mkdir()
    connect="m.folderSync.connect("+json.dumps(str(folder))+",'only test data',false,()=>true)"
    with browser(root/"desktop") as a, browser(root/"laptop") as b:
        for js, name in [(a,"Desktop"),(b,"Laptop")]:
            js("Services.prefs.setStringPref('kivo.localSync.name',"+json.dumps(name)+");m.activeSpace().name="+json.dumps(name)+";m.save()")
        a("m.closeOverview();m.togglePin(m.flows[0].tabs[0])")
        first,second=a("return m.flows[0].tabs.slice(0,2).map(t=>m.identity(t))")
        sync(a,connect.replace(",false,",",true,"))
        sync(b,connect)
        sync(a)
        home=page(a,first)["home"]["url"]
        assert home==base+"home",page(a,first)
        assert page(b,first)["visitedAt"] is None
        select(b,first)
        time.sleep(.6)
        assert page(b,first)["visitedAt"] is None,page(b,first)
        a("""const [,middle,last]=m.flows[0].tabs;
          m.togglePin(middle);m.togglePin(last);m.togglePin(middle)""")
        sync(a)
        sync(b)
        assert page(b,second)["pinSlot"]["left"]==first
        b("m.togglePin(m.flows[0].tabs[1])")
        sync(b)
        sync(a)
        assert page(a,second)["pin"]==2
        print("PASS unpin on desktop and restore the same position on laptop")
        b("m.folderSync.pause()")
        navigate(a,first,base+"desktop")
        navigate(b,first,base+"laptop")
        navigate(a,second,base+"research")
        sync(a)
        sync(b,connect)
        sync(a)
        assert page(a,first)["url"]==base+"desktop" and page(b,first)["url"]==base+"laptop"
        assert b("return window.subject.linkedBrowser.currentURI.spec")==base+"laptop"
        print("PASS offline independent navigation and wake without recency")
        for choice,path,expected in [("latest","laptop","research"),("Desktop","desktop","research"),("home","home","project")]:
            with browser(root/("third-"+choice)) as c:
                c("window.joined=null;"+connect.replace(",()=>true)",")")+".then(ok=>window.joined=ok)")
                wait(c,"document.querySelector('.starting-pages')")
                c("const r=[...document.querySelectorAll('.starting-pages input')].find(i=>i.value==="+json.dumps(choice)+"||i.parentElement.querySelector('strong').textContent==="+json.dumps(choice)+");r.click();document.querySelector('#sync-review .primary').click()")
                wait(c,"window.joined!==null")
                assert c("return window.joined"),c("return m.folderSync.status")
                assert page(c,first)["url"]==base+path,page(c,first)
                assert page(c,second)["url"]==base+expected,page(c,second)
                assert page(c,first)["visitedAt"] is None
                c("m.folderSync.pause()")
                print("PASS starting pages",choice)
        sync(a)
        select(a,first)
        menu(a,"continue")
        a("document.querySelector('#card-menu [data-action=visit]').click()")
        wait(a,"window.subject.linkedBrowser.currentURI.spec.endsWith('/laptop')")
        menu(a,"home")
        wait(a,"window.subject.linkedBrowser.currentURI.spec.endsWith('/home')")
        navigate(a,first,base+"new-home")
        menu(a,"set-home")
        sync(a)
        sync(b)
        assert page(b,first)["home"]["url"]==base+"new-home" and page(b,first)["url"]==base+"laptop"
        menu(a,"continue")
        assert a("""const icon=document.querySelector('#card-menu .device-visit button+button svg');
            const b=icon.parentElement.getBoundingClientRect(),r=icon.getBoundingClientRect();
            return r.width===16 && Math.abs(r.x+r.width/2-b.x-b.width/2)<1 && Math.abs(r.y+r.height/2-b.y-b.height/2)<1""")
        a("document.querySelector('#card-menu .device-visit [aria-label]').click()")
        wait(a,"gBrowser.selectedTab!==window.subject && gBrowser.selectedBrowser.currentURI.spec.endsWith('/laptop')")
        assert a("return m.find(gBrowser.selectedTab)===m.find(window.subject)")
        assert page(a,first)["url"]==base+"new-home"
        print("PASS Continue from, separate card, return home and intentional home change")
        navigate(a,first,base+"callback?code=private-example")
        sync(a)
        sync(b)
        assert not b("return m.folderSync.destinations("+json.dumps(first)+").some(v=>v.url.includes('private-example'))")
        assert not any(b"new-home" in p.read_bytes() for p in folder.iterdir())
        assert not a("return m.portableURL('https://app.plex.tv/auth/#!/?clientID=xyz')||m.portableURL('https://example.org/#access_token=abc')||m.portableURL('file:///test')")
        print("PASS temporary sign-in URL excluded")
        for js in (a,b):
            js("m.folderSync.pause()")
    with browser(root/"laptop") as b:
        sync(b,connect)
        assert page(b,first)["url"]==base+"laptop",page(b,first)
        assert page(b,first)["home"]["url"]==base+"new-home"
        print("PASS local URL and home persist through restart")
    if "--previous" in sys.argv:
        from first_launch_test import select_runtime
        original=demo.EXE
        previous_app=os.environ.get("XUL_APP_FILE")
        folder=root/"legacy"
        folder.mkdir()
        connect="m.folderSync.connect("+json.dumps(str(folder))+",'only test data',false,()=>true)"
        select_runtime(Path(sys.argv[sys.argv.index("--previous")+1]))
        with browser(root/"old-a") as a, browser(root/"old-b") as b:
            first=a("return m.identity(m.flows[0].tabs[0])")
            sync(a,connect.replace(",false,",",true,"))
            sync(b,connect)
            sync(a)
            b("m.folderSync.pause()")
            navigate(a,first,base+"pc")
            navigate(b,first,base+"mac")
            sync(a)
            a("m.folderSync.pause()")
        demo.EXE=original
        if previous_app:
            os.environ["XUL_APP_FILE"]=previous_app
        else:
            os.environ.pop("XUL_APP_FILE",None)
        with browser(root/"old-a") as a, browser(root/"old-b") as b:
            sync(b,connect)
            sync(a,connect)
            sync(b)
            for js,local,peer in [(a,"pc","mac"),(b,"mac","pc")]:
                assert page(js,first)["url"]==base+local,page(js,first)
                assert js("return m.folderSync.destinations("+json.dumps(first)+")[0]?.url")==base+peer
            print("PASS Preview 33 independent URLs survive migration and handoff")
    server.shutdown()
