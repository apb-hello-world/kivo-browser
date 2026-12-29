"""Three isolated profiles, different Firefox container numbers, one encrypted vault."""
import json
import tempfile
from pathlib import Path
from storage_test import browser, demo, run, wait

demo.use_staged_runtime()


def setup(js):
    js("""
    window.L=ChromeUtils.importESModule('chrome://browser/content/LibraryStore.sys.mjs');
    window.P=ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs').PlacesUtils;
    window.svc=ChromeUtils.importESModule(
      'moz-src:///toolkit/components/contextualidentity/ContextualIdentityService.sys.mjs').ContextualIdentityService;
    window.add=name=>svc.create(name,'circle','blue').userContextId;
    window.url='https://example.invalid/scoped-history';
    window.work=()=>m.spaces.find(w=>w.name==='Work fixture').context;
    window.historyOn=value=>Services.prefs.setBoolPref('kivo.localSync.history',value);
    window.shared=async()=>L.libraryFor(await L.libraryReady,work());
    window.hits=async id=>(await L.containerHistory(id)).filter(x=>x.url===url).length;
    window.review=()=>document.querySelector('#sync-review[open]');
    window.idle=()=>!document.querySelector('#sync-provider-settings').disabled;
    """)


def sync(js, expression="m.folderSync.sync()"):
    wait(js, "idle()")
    assert run(js, "return await " + expression), js("""return [m.folderSync.status,
      Services.console.getMessageArray().filter(x=>x.message.includes('Kivo Sync'))
        .slice(-3).map(x=>x.message)]""")


def join_with_review(js, expression):
    js("window.done=null;"+expression+".then(result=>window.done=result)")
    wait(js, "review()||done!==null")
    if js("return !!review()"):
        js("review().querySelector('.primary').click()")
    wait(js, "done!==null")
    assert js("return done"), js("return m.folderSync.status")


def check_after_delete(js):
    assert run(js, """const shelf=await shared();
      return shelf.books.length===1 && shelf.books[0].url===url+'-new' &&
        !shelf.meta[shelf.books[0].guid]?.later && !!await P.bookmarks.fetch({url}) &&
        !await P.history.hasVisits(url) && !await hits(work())""")


with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp:
    root = Path(tmp)
    vault = root / "vault"
    vault.mkdir()
    join = "m.folderSync.connect("+json.dumps(str(vault))+",'fixture only',false,()=>true)"
    with browser(root/"one") as a, browser(root/"two") as b:
        for profile in (a, b):
            setup(profile)
        a("""const w=m.activeSpace();w.name='Work fixture';w.context=add('Business');
          const f=m.make('Default store');f.context=0;w.flows.push(f);m.newCard(f);
          const local=m.makeSpace('Local');local.localOnly=true;local.context=add('Local fixture');
          local.flows.push(m.make('Local only'));m.spaces.push(local);m.save()""")
        b("window.wrong=add('Unrelated')")
        sync(a, join.replace(",false,", ",true,"))
        join_with_review(b, join)
        assert b("return wrong!==work()")
        for js in (a, b):
            sync(js, "m.folderSync.enableLibrary(true)")
        run(a, """
          const shelf=await shared();
          const item=await L.namedBookmarks(shelf).insert({url,title:'Business'});
          shelf.meta[item.guid]={groups:['Work'],note:'Private annotation',later:true};
          const local=L.libraryFor(await L.libraryReady,m.spaces.find(w=>w.localOnly).context);
          await L.namedBookmarks(local).insert({url,title:'Local only'});
          L.saveLibrary();
          await L.applyContainerVisits(work(),[{after:{url,title:'Business',stamp:Date.now()-3000}}],()=>true);
          await P.history.insert({url,title:'Default',visits:[{date:new Date(Date.now()-2000)}]});
          historyOn(true);
        """)
        b("historyOn(false)")
        sync(a)
        sync(b)
        assert run(b,"""const shelf=await shared();
          return shelf.books.length===1 && shelf.meta[shelf.books[0].guid].later &&
            shelf.meta[shelf.books[0].guid].note==='Private annotation' &&
            !L.libraryFor(await L.libraryReady,wrong).books.length &&
            !await P.bookmarks.fetch({url}) && !await hits(work()) && !await P.history.hasVisits(url)""")
        b("historyOn(true)")
        sync(b)
        assert run(b,"return await hits(work())===1 && !await hits(wrong) && await P.history.hasVisits(url)")
        # Keep the same URL in another container. The third profile goes
        # offline with the old bookmark, its Read Later flag and both visits.
        run(a,"await P.bookmarks.insert({parentGuid:P.bookmarks.unfiledGuid,url,title:'Keep'})")
        sync(a)
        with browser(root/"three") as c:
            setup(c)
            c("historyOn(true)")
            join_with_review(c, join)
            sync(c, "m.folderSync.enableLibrary(true)")
            sync(c)
            assert run(c,"""const shelf=await shared();
              return shelf.books[0]?.url===url && shelf.meta[shelf.books[0].guid].later &&
                !!await P.bookmarks.fetch({url}) && await hits(work())===1 && await P.history.hasVisits(url)""")
            wait(c, "(m.folderSync.pause(),m.database.syncOwner!==window)")
        # Finish receiving the default copy and the third profile's changes
        # before removing the named copy and clearing default history.
        sync(b)
        assert run(b, "return !!await P.bookmarks.fetch({url}) && !!(await shared()).books.length")
        run(b,"""const shelf=await shared();
          await L.namedBookmarks(shelf).remove(shelf.books);L.saveLibrary();
          await P.history.remove(url)""")
        sync(b)
        sync(a)
        assert run(a,"return !(await shared()).books.length && !await P.history.hasVisits(url) && await hits(work())===1")
        run(a,"await L.removeVisits(work())")
        sync(a)
        sync(b)
        assert run(b,"return !await hits(work()) && !(await shared()).books.length")
        print("PASS encrypted scoped bookmarks, history opt-out, identity mapping and independent deletes")
        with browser(root/"three") as c:
            setup(c)
            assert run(c, "return (await shared()).books[0]?.url===url && await hits(work())===1")
            run(c, """await L.namedBookmarks(await shared()).insert({url:url+'-new',title:'Offline'});
              L.saveLibrary()""")
            sync(c, join)
            for js in (c, a, b, c, b, a):
                sync(js)
                check_after_delete(js)
        with browser(root/"three") as c:
            setup(c)
            check_after_delete(c)
            sync(c, join)
            for js in (a, b, c):
                sync(js)
                check_after_delete(js)
        print("PASS offline addition survives deletes, replay and restart without resurrection")
