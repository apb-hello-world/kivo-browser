"""Exercise shared Undo in actual browser chrome, with test data only."""
import base64
import json
import tempfile
import threading
import time
from contextlib import ExitStack
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from storage_test import browser, demo, run, wait


class Page(BaseHTTPRequestHandler):
    requests = 0

    def do_GET(self):
        if self.path.endswith(".bin"):
            Page.requests += 1
        self.send_response(200)
        self.send_header("Content-Type","application/octet-stream" if self.path.endswith(".bin") else "text/html")
        self.send_header("Content-Length","4")
        self.end_headers()
        self.wfile.write(b"test")


demo.PREFS+='user_pref("cardbrowser.navigation.behavior","Always open");\n'
demo.PREFS+='user_pref("cardbrowser.firstFlight.v1",true);\n'
setup="""window.q=s=>document.querySelector(s);window.all=s=>Array.from(document.querySelectorAll(s));
  window.buttons=()=>all('#kivo-library [title="Remove from list"]');
  window.notices=()=>all('.kivo-undo');window.undo=()=>q('.kivo-undo-action').click();
  window.L=ChromeUtils.importESModule('chrome://browser/content/LibraryStore.sys.mjs');
  window.B=ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs').PlacesUtils.bookmarks;
  m.closeOverview();m.library.open('Downloads');"""
with ExitStack() as cleanup:
    root=Path(cleanup.enter_context(tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True)))
    server=cleanup.enter_context(ThreadingHTTPServer(("127.0.0.1",0),Page))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    cleanup.callback(server.shutdown)
    base="http://127.0.0.1:%d/" % server.server_port
    demo.SITES=[base]
    with browser(root/"profile") as js:
        js(setup)
        run(js,"""const {Downloads}=ChromeUtils.importESModule('resource://gre/modules/Downloads.sys.mjs');
          for(const file of ['a.bin','b.bin','c.bin']){
            const d=await Downloads.createDownload({source:BASE+file,target:PathUtils.join(ROOT,file)});
            await (await Downloads.getList(Downloads.PUBLIC)).add(d);await d.start();
          }""".replace("BASE",json.dumps(base)).replace("ROOT",json.dumps(str(root))))
        wait(js,"buttons().length===3")
        js("buttons().forEach(b=>b.click())")
        wait(js,"!buttons().length && notices().length===1 && notices()[0].textContent.includes('3 downloads')")
        js("q('.kivo-undo-action').focus()")
        wait(js,"q('.kivo-countdown').style.animationPlayState==='paused'")
        time.sleep(8.2)
        assert js("return !!q('.kivo-undo-action')")
        js("""const r=q('.kivo-undo').getBoundingClientRect();
            window.synthesizeMouseEvent('mousemove',r.x+20,r.y+15,{buttons:0},{isDOMEventSynthesized:true});
            q('.kivo-undo-action').blur()""")
        wait(js,"q('.kivo-undo:hover i')?.style.animationPlayState==='paused'")
        js("window.synthesizeMouseEvent('mousemove',500,80,{buttons:0},{isDOMEventSynthesized:true})")
        wait(js,"q('.kivo-undo i')?.style.animationPlayState==='running'")
        js("undo()")
        wait(js,"buttons().length===3 && !notices().length")
        print("PASS three rapid removals, keyboard and mouse pause, resume and undo")
        run(js,"""const state=await L.libraryReady;
          state.collections.push('Fieldwork');
          for(let i=0;i<2;i++){
            const x=await B.insert({url:'https://undo.invalid/'+i,title:'Undo '+i,parentGuid:B.unfiledGuid});
            state.meta[x.guid]={groups:['Fieldwork'],later:true,note:'preserved'};
          }
          L.saveLibrary();m.library.open('Bookmarks')""")
        wait(js,"all('.kl-tile').some(t=>t.textContent.includes('Undo 1'))")
        js("""const input=q('.kl-search');input.value='undo.invalid';input.oninput();
          q('.kl-tile button').dispatchEvent(new window.MouseEvent('click',{bubbles:true,cancelable:true,ctrlKey:true}));
          q('.kl-selection button').click();q('.kl-danger').click();q('#library-form .kl-primary').click()""")
        wait(js,"notices().length===1 && !q('.kl-tile')")
        js("m.library.open('Downloads')")
        wait(js,"buttons().length===3")
        js("buttons()[0].click()")
        wait(js,"notices().length===2 && buttons().length===2")
        time.sleep(.3)
        (demo.ROOT/"dist/undo-stack.png").write_bytes(base64.b64decode(js.call("WebDriver:TakeScreenshot",full=False)["value"]))
        js("undo()")
        wait(js,"notices().length===1")
        assert run(js,"""const s=await L.libraryReady;
          for(let i=0;i<2;i++){
            const x=await B.fetch({url:'https://undo.invalid/'+i});
            if(s.meta[x.guid].note!=='preserved'||!s.meta[x.guid].later||!s.meta[x.guid].groups.includes('Fieldwork'))return false;
          }return true""")
        js("undo()")
        wait(js,"buttons().length===3 && !notices().length")
        print("PASS independent stacks and bookmark metadata")
    with browser(root/"profile",purge=False) as js:
        js(setup)
        wait(js,"buttons().length===3")
        js("buttons()[0].click()")
        wait(js,"buttons().length===2 && notices().length===1")
        js("undo()")
        wait(js,"buttons().length===3 && !notices().length")
        assert Page.requests==3 and all((root/f).read_bytes()==b"test" for f in ("a.bin","b.bin","c.bin"))
        print("PASS restart and history-only undo without network requests or file changes")
        js("m.library.open('Bookmarks')")
        group="all('.kl-entry').find(x=>x.libraryEntry.group==='Fieldwork')"
        wait(js,group)
        js(group+".click()")
        wait(js,"q('[title=\"Edit collection\"]')")
        js("""q('[title="Edit collection"]').click();
            q('[title="Remove collection and keep bookmarks"]').click();
            q('#library-form .kl-primary').click()""")
        wait(js,"notices().length===1 && !q('#library-form')")
        js("undo()")
        wait(js,"!notices().length && "+group)
        assert run(js,"const s=await L.libraryReady;return Object.values(s.meta).filter(x=>x.groups?.includes('Fieldwork')).length===2")
        print("PASS collection and memberships")
        js("q('.kl-tabs button').click()")
        for _ in range(2):
            js("m.newNote();q('#note-editor').close()")
            time.sleep(.2)
        js("""const notes=m.canvasItems.local();
            m.canvasItems.bulk(notes,'trash');notes[0].removedAt+=100;m.canvasItems.change()""")
        wait(js,"notices().length===1 && notices()[0].textContent.includes('2 items')")
        js("undo()")
        wait(js,"notices()[0]?.textContent.includes('1 restored · 1 skipped')")
        assert js("return m.noteBoxes().length===1")
        js("q('.kivo-undo-dismiss').click();m.canvasItems.trash(m.noteBoxes()[0])")
        wait(js,"notices().length===1")
        wait(js,"!notices().length")
        assert js("return !m.noteBoxes().length")
        print("PASS mixed Trash batch, dismissal and expiry")
