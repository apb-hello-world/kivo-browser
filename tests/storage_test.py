"""Exercise the actual chrome code against temporary Kivo profiles only."""
import json, socket, time, tempfile, sqlite3
from pathlib import Path
from contextlib import contextmanager
import demo
demo.SITES = ["https://example.invalid/one","https://example.invalid/one","https://example.invalid/three"]
demo.PREFS += 'user_pref("network.dns.localDomains", "example.invalid");\n'
@contextmanager
def browser(profile, legacy=False, failed=False, *, purge=True, urls=None, on_launch=None,
            clean_exit_timeout=None):
    port=profile/"MarionetteActivePort"
    port.unlink(missing_ok=True)
    process=demo.launch(profile,True,purge=purge,**({"urls":urls} if urls is not None else {}))
    try:
        if on_launch:
            on_launch(process)
        for _ in range(220):
            if port.exists() and port.stat().st_size: break
            if process.poll() is not None: raise RuntimeError(process.returncode)
            time.sleep(.1)
        # LaunchServices registers even a headless app. Route links back as
        # soon as the test browser is up, including during long benchmarks.
        demo.restore_link_handler()
        with socket.create_connection(("127.0.0.1",int(port.read_text())),30) as sock:
            f=sock.makefile("rb")
            def recv():
                n=b""
                while (b:=f.read(1))!=b":":
                    if not b: raise EOFError
                    n+=b
                return json.loads(f.read(int(n)))
            recv()
            def call(name,**params):
                payload=json.dumps([0,1,name,params]).encode()
                sock.sendall(str(len(payload)).encode()+b":"+payload)
                _,_,err,result=recv()
                if err: raise RuntimeError(err)
                return result
            call("WebDriver:NewSession",capabilities={"alwaysMatch":{}})
            call("Marionette:SetContext",value="chrome")
            def js(script):
                return call("WebDriver:ExecuteScript",script="const m=window.CardFlows;"+script,args=[],newSandbox=True)["value"]
            for _ in range(80):
                if js("return !!m?.ready" if legacy else "return !!(m?.storageReady || m?.storageError)"):break
                time.sleep(.1)
            print("startup", js("return [m?.ready,m?.storageReady,m?.storageError,m?.spaces.length,Services.console.getMessageArray().filter(x=>/kivo-|KivoStore|flows.js|fly-mode.js|Kivo storage/.test(x.message)).slice(-5).map(x=>x.message.slice(0,400))]"),flush=True)
            if not legacy:
                assert js("return !!m.storageError" if failed else "return !!m?.storageReady && !m.storageError")
            js.call=call
            yield js
            call("Marionette:Quit",flags=["eForceQuit"])
        if clean_exit_timeout is not None:
            started = time.monotonic()
            code = process.wait(timeout=clean_exit_timeout)
            if code != 0:
                raise RuntimeError(f"Browser exited with code {code}")
            print(f"PASS clean browser exit in {time.monotonic() - started:.2f}s", flush=True)
    finally:
        try: process.wait(timeout=5)
        except Exception:
            process.terminate()
            process.wait(timeout=10)

def wait(js,expr):
    for _ in range(100):
        if js("return !!("+expr+")"): return
        time.sleep(.1)
    raise AssertionError(expr)

def run(js,script):
    js("window.testResult=null;(async()=>{"+script+"})().then(x=>window.testResult={x},e=>window.testResult={error:String(e)+e.stack})")
    wait(js,"window.testResult")
    result=js("return window.testResult")
    assert not result.get("error"),result
    return result.get("x")

if __name__=="__main__":
    with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
        profile=Path(tmp)/'first'
        file=json.dumps(str(Path(tmp)/'export.kivo'))
        with browser(profile) as js:
            print(js("return m.spaces.map(w=>[w.name,w.flows.map(f=>f.tabs.length)])"))
            js("""m.activeSpace().name='Storage test';m.save();
                const [a,b,c]=m.rows()[0].tabs;m.togglePin(a);m.toggleFavorite(a);
                m.coordinates.set(a,{x:123,y:456});m.join(c,b,'My split');
                m.newNote(null,a); const editor=document.getElementById('note-editor');
                const field=editor.querySelector('input');field.value='Saved note';
                field.dispatchEvent(new window.Event('input'));editor.close();
                m.logActivity("Test","Storage");m.save()""")
            time.sleep(.7)
            body = 'Escaped "quotes" and \\ paths\n]},"notes":[] 📝'
            js("window.savedBody=" + json.dumps(body) + """;window.beforeEdit=m.database.data;
                const note=m.noteBoxes()[0];note.body=savedBody;m.canvasItems.bodyChanged(note)""")
            assert run(js, """const current=m.database.data;
                if(JSON.parse(current).notes[0].body!==savedBody)return false;
                try {await m.database.applySync(beforeEdit,beforeEdit,"null");return false;}
                catch(e) {if(!String(e).includes("Workspace changed"))throw e;}
                try {await m.database.applySync(current,"{}","null");return false;}
                catch(e) {if(!String(e).includes("Invalid Kivo backup"))throw e;}
                return m.database.data===current && m.database.syncState===null;""")
            print("PASS escaped note text and rejected stale or invalid Sync updates")
            print(js("return [m.storageError,JSON.parse(m.database.data).spaces[0].name,String(m.database.error)]"))
            assert run(js,"""Services.prefs.setIntPref("cardbrowser.snapshotCount",2);
                for(let i=0;i<3;i++) await m.database.snapshot();
                return (await m.database.snapshots()).length""")==2
            run(js,"await m.backup.exportFile("+file+",'local test only')")
            print("snapshots and encryption OK")
            old=js("return m.database.data")
            assert run(js,"""const path="""+file+""";
              const bytes=await IOUtils.read(path); bytes[bytes.length-1]^=1;
              await IOUtils.write(path+'.damaged',bytes);
              try{await m.backup.readFile(path+'.damaged','local test only');return false;}catch{return true;}""")
            assert js("return m.database.data")==old
            js("window.priv=window.OpenBrowserWindow({private:true})")
            wait(js,"window.priv?.CardFlows?.ready")
            assert js("const p=window.priv.CardFlows;p.activeSpace().name='Private sentinel';p.save();return !p.database")
            js("window.priv.close()")
            assert 'Private sentinel' not in js("return m.database.data")
            print("tamper rejection and private isolation OK")
        with browser(profile) as js:
            assert js("return m.spaces[0].name")=="Storage test"
            print(js("return [m.noteBoxes().map(n=>n.title),m.workspacePins().length,m.rows().map(r=>r.tabs.length),m.storageError]"))
            assert js("return m.noteBoxes()[0]?.title==='Saved note' && m.workspacePins().length===1 && m.rows()[0].tabs.length===2")
            assert js("return m.noteBoxes()[0].body")==body
            print("restart OK")
            js("window.other=window.OpenBrowserWindow()")
            wait(js,"window.other?.CardFlows?.storageReady || window.other?.CardFlows?.storageError")
            time.sleep(.5)
            info=js("""const o=window.other.CardFlows;
              return [o.storageError,o.spaces.map(w=>w.name),o.flows.flatMap(f=>f.tabs).map(t=>t.hasAttribute('pending')),!!window.other.document.querySelector('#fly')]""")
            print("second window",info)
            assert info==[None,['Storage test'],[True]*3,True]
            assert js("return window.other.CardFlows.noteBoxes()[0].body")==body
            js("""const o=window.other.CardFlows;
                window.other.gBrowser.selectedTab=o.flows[0].tabs[0];o.closeOverview()""")
            wait(js,"!window.other.CardFlows.flows[0].tabs[0].hasAttribute('pending')")
            assert js("return window.other.CardFlows.flows[0].tabs.slice(1).every(t=>t.hasAttribute('pending'))")
            js("m.activeSpace().name='Updated';m.save()")
            wait(js,"window.other.CardFlows.spaces[0].name==='Updated'")
            js("window.other.close()")
            time.sleep(.5)
            assert js("return m.flows[0].tabs.length===3")
        with browser(Path(tmp)/'second') as js:
            for pwd in ['wrong','local test only']:
                result=run(js,"""let data;try{data=await m.backup.readFile("""+file+","+json.dumps(pwd)+""");}catch{return false;}
                  await m.database.recover(data);return true""")
                assert result==(pwd!='wrong')
            print(js("return m.spaces.map(w=>[w.name,w.localOnly])"))
            assert js("return m.spaces.length===2 && m.spaces[1].localOnly")
            print("fresh profile recovery OK")
        path=Path(tmp)/"second"/"kivo.sqlite"
        with sqlite3.connect(path) as conn:
            conn.execute("""CREATE TRIGGER abort_restore BEFORE UPDATE ON workspace
              WHEN json_array_length(NEW.data,'$.spaces')>2
              BEGIN SELECT RAISE(ABORT,'interrupted restore test'); END""")
        with browser(Path(tmp)/"second") as js:
            assert run(js,"""const raw=await m.backup.readFile("""+file+""",'local test only');
              try {await m.database.recover(raw);return false;}
              catch(e) {return String(e).includes('interrupted restore test') && m.spaces.length===2;}""")
        with sqlite3.connect(path) as conn:
            assert len(json.loads(conn.execute("SELECT data FROM workspace WHERE id=1").fetchone()[0])["spaces"])==2
            print("interrupted restore rollback OK")
