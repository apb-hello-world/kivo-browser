"""Preview 37. Independent Places databases and a real encrypted folder."""
import base64, json, os, tempfile, time
from pathlib import Path
from storage_test import browser, demo, run, wait

demo.use_staged_runtime()

def init(js):
    js("""window.q=s=>document.querySelector(s);
      window.B=ChromeUtils.importESModule("resource://gre/modules/PlacesUtils.sys.mjs").PlacesUtils.bookmarks;
      window.L=ChromeUtils.importESModule('chrome://browser/content/LibraryStore.sys.mjs');
      window.adapter=ChromeUtils.importESModule('chrome://browser/content/LibrarySync.sys.mjs');
      window.choose=value=>{const p=q('#sync-provider-bookmarks');p.value=value;p.onchange()};
      window.url='https://library.invalid/private-example';
      window.list=async()=> (await adapter.captureLibrary()).filter(([,v])=>v.url===url);
      window.idle=()=>!q('#sync-provider-settings').disabled;
    """)

def sync(js,expr="m.folderSync.sync()"):
    wait(js,"idle()")
    assert run(js,"return await "+expr),js("return m.folderSync.status")

def enable(js,cancel=False,bulk=False):
    js("q('.sync-bulk button').click()" if bulk else "choose('kivo')")
    wait(js,"q('.library-review')||idle()")
    assert js("return !!q('.library-review')"),js("return m.folderSync.status")
    if cancel:
        if os.getenv("KIVO_SHOTS"):
            Path("dist/library37-review.png").write_bytes(base64.b64decode(
                js.call("WebDriver:TakeScreenshot",full=False)["value"]))
        assert js("return q('.library-review footer').getBoundingClientRect().bottom<q('.library-review').getBoundingClientRect().bottom")
        assert js("""const item=q('.library-review input'),total=q('.library-total');
          const initial=total.textContent;item.click();return total.textContent!==initial""")
        js("q('.library-review').close()")
    else:
        js("q('.library-review .primary').click()")
    wait(js,"idle()")
    assert js("return m.syncOptions.booksEnabled()")!=cancel,js("return m.folderSync.status")

with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    root=Path(tmp)
    folder=root/'vault'
    folder.mkdir()
    connect="m.folderSync.connect("+json.dumps(str(folder))+",'temporary passphrase',false,()=>true)"
    with browser(root/'desktop') as a,browser(root/'laptop') as b:
        for js in [a,b]:
            init(js)
            run(js,"""const x=await B.insert({parentGuid:B.unfiledGuid,title:'Example',url});
              window.localGuid=x.guid;""")
        run(a,"""const state=await L.libraryReady;
          const w=m.activeSpace(),f=m.current();
          state.rules.push({workspace:w.id,flow:f.id,pattern:"*.example.invalid",aliases:["example.invalid","short.invalid"],enabled:true,context:-1},
            {workspace:w.id,flow:f.id,pattern:"example.invalid",enabled:false,context:0});
          state.collections.push("Research");
          state.meta[localGuid]={groups:["Research"],tags:"interesting",note:"private note",later:true};
          state.saved.push({name:"Saved sample",pages:[{url,title:"Example",pin:true}]});
          L.saveLibrary();
          window.folder=(await B.insert({type:B.TYPE_FOLDER,parentGuid:B.toolbarGuid,title:"Subfolder"})).guid;
          window.nested=(await B.insert({parentGuid:folder,title:'Another copy',url})).guid;""")
        sync(a,connect.replace(",false,",",true,"))
        sync(b,connect)
        b("q('#card-settings').click();q('[aria-controls=settings-sync]').click()")
        enable(a)
        sync(b)
        assert run(b,"return (await list()).length===1 && !(await L.libraryReady).collections.length")
        b("q('.sync-bulk button:last-child').click()")
        wait(b,"idle()")
        enable(b,True,bulk=True)
        assert b("return m.syncOptions.enabled().slice(0,3).every(v=>!v)")
        assert run(b,"return (await list()).length===1")
        enable(b,bulk=True)
        assert b("return m.syncOptions.enabled().slice(0,3).every(Boolean)")
        b("q('#card-options').hidePopover()")
        b("window.nested="+json.dumps(a("return nested"))+";window.folder="+json.dumps(a("return folder")))
        assert run(b,"""const s=await L.libraryReady;
          return (await list()).length===2 && s.meta[localGuid]?.note==='private note' &&
            s.meta[localGuid].tags==='interesting' && s.meta[localGuid].later &&
            s.rules.length===2 && s.rules[0].pattern==="*.example.invalid" && s.rules[0].context===-1 && s.rules[0].aliases.join() === "example.invalid,short.invalid" &&
            !s.rules[1].enabled && s.rules[1].context===0 &&
            s.saved.some(x=>x.name==='Saved sample'&&x.pages[0].pin) &&
            (await B.fetch(nested))?.parentGuid===folder""")
        assert run(b,"""const snap=await IOUtils.readJSON((await m.database.snapshots())[0]);
          return snap.library.filter(([,v])=>v.url===url).length===1""")
        print("PASS opt-in, cancel, merge, local GUID, folder duplicate, metadata, saved flow and snapshot")
        sync(a)
        sync(b)
        run(a,"await B.update({guid:nested,title:'Automatic change'})")
        for _ in range(50):
            if run(b,"return (await B.fetch(nested))?.title==='Automatic change'"):
                break
            time.sleep(.5)
        else:
            raise AssertionError([js("return m.folderSync.status") for js in (a,b)])
        print("PASS automatic Places change without Sync now")
        run(b,"""const s=await L.libraryReady;
          s.collections=['Reading'];s.collectionIds[0][0]='Reading';
          Object.assign(s.meta[localGuid],{groups:['Reading'],read:true,later:false});
          s.rules.reverse();s.rules[0].enabled=true;s.rules[1].pattern="edited.invalid";s.rules[1].aliases=["short.invalid"];
          s.saved=[];L.saveLibrary();
          await B.update({guid:localGuid,title:'Edited',parentGuid:B.menuGuid,index:B.DEFAULT_INDEX});""")
        sync(b)
        sync(a)
        assert run(a,"""const s=await L.libraryReady,x=await B.fetch(localGuid);
          return x.title==='Edited' && x.parentGuid===B.menuGuid && s.meta[localGuid].read &&
            !s.meta[localGuid].later && s.meta[localGuid].groups[0]==='Reading' && !s.saved.length && s.rules[0].enabled && s.rules[1].pattern==='edited.invalid' && s.rules[1].aliases.join()==='short.invalid'""")
        run(a,"const s=await L.libraryReady;s.rules.splice(1);L.saveLibrary()")
        sync(a)
        sync(b)
        assert run(b,"const s=await L.libraryReady;return s.rules.length===1 && s.rules[0].pattern==='example.invalid'")
        print("PASS routing order, toggle, edit and permanent removal")
        file=json.dumps(str(root/'export.kivo'))
        run(a,"await m.backup.exportFile("+file+",'temporary backup')")
        for js,note in [(a,"Desktop"),(b,"Laptop")]:
            run(js,"const s=await L.libraryReady;s.meta[localGuid].note="+json.dumps(note)+";L.saveLibrary()")
        sync(a)
        assert not run(b,"return await m.folderSync.sync()")
        assert b("return !!m.folderSync.review")
        sync(b,"m.folderSync.resolve('both')")
        sync(a)
        for js in [a,b]:
            assert run(js,"return (await list()).map(([,v])=>v.note).sort()")==["","Desktop","Laptop"]
        run(a,"for(const [k,v] of await list())if(v.note)await B.remove(k.slice(6))")
        print("PASS concurrent bookmark edits and Keep both")
        run(b,"await B.insert({parentGuid:folder,title:'Concurrent',url:'https://added.invalid/'})")
        run(a,"await B.remove(folder)")
        sync(a)
        sync(b)
        sync(a)
        for js in [a,b]:
            assert run(js,"return (await B.fetch({url:'https://added.invalid/'})).parentGuid===B.unfiledGuid")
        assert run(b,"return !(await list()).length")
        print("PASS reverse edits, folder moves, collection rename and deletions")
        for f in [*folder.glob('*.replica'),root/'export.kivo']:
            for private in [b'library.invalid',b'private note',b'Saved sample']:
                assert private not in f.read_bytes()
        a("choose('off')")
        wait(a,"idle()")
        run(a,"const data=JSON.parse(await m.backup.readFile("+file+",'temporary backup'));await adapter.recoverLibrary(data.library)")
        assert run(a,"return (await list()).length===2")
        sync(a)
        sync(b)
        assert run(b,"return !(await list()).length")
        b("""Services.prefs.setStringPref('services.sync.username','test@example.invalid');
          Services.prefs.setBoolPref('services.sync.engine.bookmarks',true)""")
        assert not b("return m.syncOptions.booksEnabled()")
        print("PASS encrypted export, additive recovery, opt-out, Firefox ownership")
    with browser(root/'laptop') as b:
        init(b)
        b("Services.prefs.clearUserPref('services.sync.username')")
        sync(b,connect)
        assert run(b,"return !(await list()).length")
        print("PASS restart without resurrection")
