"""Exercise the real sidebar and Places against a disposable Firefox profile."""
import base64, os, tempfile, threading, time
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from storage_test import browser, demo, run, wait

class Stream(BaseHTTPRequestHandler):
    def do_GET(self):
        size=1024*1024
        offset=int(self.headers.get("Range","bytes=0-").split("=")[1].split("-")[0])
        self.send_response(206 if offset else 200)
        if offset:
            self.send_header("Content-Range",f"bytes {offset}-{size-1}/{size}")
        self.send_header("Content-Length", str(size-offset))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("ETag", '"sample"')
        self.end_headers()
        try:
            for pos in range(offset,size,8192):
                self.wfile.write(bytes(min(8192,size-pos)))
                time.sleep(.08)
        except OSError:
            pass

demo.PREFS+='user_pref("cardbrowser.navigation.behavior","Always open");\nuser_pref("cardbrowser.confirmClose",false);\n'
with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as temp, ThreadingHTTPServer(("127.0.0.1",0),Stream) as server:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    with browser(Path(temp)/"test") as js:
        def shot(name):
            if os.getenv("KIVO_SHOTS"):
                time.sleep(.35)
                Path("dist/library-actions-"+name+".png").write_bytes(base64.b64decode(
                    js.call("WebDriver:TakeScreenshot",full=False)["value"]))
        js("""m.closeOverview();window.q=s=>document.querySelector(s);
          window.all=s=>Array.from(document.querySelectorAll(s));
          window.first=gBrowser.selectedTab;
          window.other=m.rows()[0].tabs.find(t=>t!==first);
          window.second=m.make("Sleeping");m.flows.push(second);m.insert(other,second);
          m.fold(second);gBrowser.discardBrowser(other);
          m.restoreCamera({zoom:.12,x:-10,y:-10})""")
        wait(js,"other.hasAttribute('pending')&&all('.map-tile').some(t=>t.cardTab===other)")
        print("Folded flow renders sleeping card without waking")
        js("m.jumpCard(first)")
        wait(js,"m.isFitted(first)")
        js("m.requestClose(first)")
        wait(js,"!first.isConnected && m.isFitted(gBrowser.selectedTab)")
        print("Edge-to-edge preserved")
        run(js,"""const {PlacesUtils:p}=ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs');
          for(let i=0;i<5;i++){
            const url='https://bulk.invalid/'+i,title='Bulk '+i;
            await p.bookmarks.insert({parentGuid:p.bookmarks.unfiledGuid,url,title});
            await p.history.insert({url,title,visits:[{date:new Date()}]});
          }""")
        js("m.library.open('Bookmarks')")
        wait(js,"all('.kl-tile').length>=5")
        js("""window.search=()=>{const input=q('.kl-search');input.value='bulk.invalid';input.oninput()};
          search();window.pick=(i,mod)=>all('[data-kl-item]')[i].querySelector('button').dispatchEvent(
            new window.MouseEvent('click',{bubbles:true,cancelable:true,[mod]:true}));
          pick(0,'ctrlKey');pick(2,'shiftKey');pick(4,'ctrlKey')""")
        assert js("return all('[data-kl-selected]').length===4 && !q('#library-form')")
        assert js("""return all('.kl-tile[data-kl-selected]').every(tile=>{
          const ring=getComputedStyle(tile,'::after');
          return ring.pointerEvents==='none' && ring.borderTopStyle==='solid' &&
            ring.borderTopColor===getComputedStyle(tile).borderTopColor;
        })""")
        shot("bookmarks")
        js("q('.kl-selection button').click()")
        assert js("return all('.kl-tile[data-kl-selected]').length===5")
        js("pick(3,'ctrlKey')")
        js("q('.kl-danger').click();q('#library-form .kl-primary').click()")
        wait(js,"all('.kl-tile').length===1")
        js("m.library.open('History')")
        wait(js,"all('.kl-history').length>=5")
        js("""search();q('.kl-selection button').click();
           q('.kl-selection button').click()""")
        shot("history")
        assert js("return all('[data-kl-selected]').length===5 && q('.kl-history').offsetHeight<48")
        js("q('.kl-danger').click();q('#library-form .kl-primary').click()")
        wait(js,"!q('.kl-history')")
        js("m.library.open('Bookmarks');search()")
        wait(js,"all('.kl-tile').length===1")
        print("Filtered selection, multi-delete and History isolation passed")
        js("q('.kl-tabs button').click()")
        run(js,"""const {Downloads}=ChromeUtils.importESModule('resource://gre/modules/Downloads.sys.mjs');
          window.dl=await Downloads.createDownload({source:'http://127.0.0.1:PORT/stream',
            target:{path:PathUtils.join(PathUtils.profileDir,'sample.bin'),partFilePath:PathUtils.join(PathUtils.profileDir,'sample.part')},tryToKeepPartialData:true});
          await (await Downloads.getList(Downloads.PUBLIC)).add(dl);
          dl.start().catch(()=>{});""".replace("PORT",str(server.server_port)))
        wait(js,"q('.kl-notice progress')?.value>0")
        js("q('.kl-notice button[title=Pause]').click()")
        wait(js,"q('.kl-notice button[title=Resume]')")
        js("""const strip=all('.card-strip').find(b=>b.cardTab===gBrowser.selectedTab);
          strip.dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2}));
          q('#card-menu [data-action=library]').click();
          q('#card-menu [data-action=collection]').click()""")
        wait(js,"q('#library-form')")
        js("""all('#library-form input').at(-1).value='Reading';q('#library-form .kl-primary').click()""")
        wait(js,"q('.kl-timed i') && all('.kl-notice').length===2")
        shot("notices")
        js("""const r=q('.kl-timed').getBoundingClientRect();
          window.synthesizeMouseEvent('mousemove',r.x+20,r.y+15,{buttons:0},{isDOMEventSynthesized:true});""")
        wait(js,"q('.kl-timed i')?.style.animationPlayState==='paused'")
        time.sleep(5.7)
        assert js("return !!q('.kl-timed')")
        js("window.synthesizeMouseEvent('mousemove',500,80,{buttons:0},{isDOMEventSynthesized:true})")
        wait(js,"q('.kl-timed i')?.style.animationPlayState==='running'")
        print("Hover holds the notification beyond its deadline and resumes on leave")
        assert js("return q('.kl-notice').textContent.includes('Reading')")
        js("q('.kl-notice button[title=Resume]').click()")
        wait(js,"q('.kl-notice button[title=Pause]') && !dl.stopped")
        js("q('.kl-timed button').click()")
        wait(js,"q('#kivo-library h1')?.textContent==='Reading'")
        wait(js,"dl.currentBytes>0 && !dl.stopped")
        js("""window.downloadMenu=()=>all('.kl-entry').find(b=>b.libraryEntry.key==='Downloads')
          .dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2}));
          downloadMenu()""")
        assert js("return !q('#card-menu:popover-open [data-action=pause]').disabled")
        js("q('#card-menu:popover-open [data-action=pause]').click()")
        wait(js,"dl.stopped && dl.canceled")
        js("downloadMenu();q('#card-menu:popover-open [data-action=resume]').click()")
        wait(js,"!dl.stopped")
        run(js,"await dl.cancel();await dl.finalize(true)")
        js("""m.canvasItems.all().push(...['A','B'].map((title,i)=>({
          id:window.crypto.randomUUID(),space:m.activeSpace().id,title,body:'',x:i*500,y:100,w:300,h:220
        })));m.canvasItems.save();m.library.open('Notes')""")
        wait(js,"all('[data-kl-item]').length===2")
        js("""q('.kl-selection button').click();q('.kl-selection button').click();
          q('.kl-danger').click();q('#library-form .kl-primary').click()""")
        wait(js,"m.noteBoxes().length===0")
        js("m.library.open('Trash')")
        wait(js,"all('[data-kl-item]').length===2")
        js("""q('.kl-selection button').click();q('.kl-selection button').click();
          q('.kl-selection [title=Restore]').click();q('#library-form .kl-primary').click()""")
        wait(js,"m.noteBoxes().length===2")
        print("Download progress, pause, resume, stacked notices and collection jump passed")
    server.shutdown()
