"""Real Sync UI, independent profiles, encrypted throwaway folder."""
import base64
import json
from pathlib import Path
import tempfile
import time

from storage_test import browser, demo, run, wait


def sync(js, expression="m.folderSync.sync()"):
    assert run(js, "return await " + expression), js("return m.folderSync.status")


def drafts(js):
    return js("""return m.canvasItems.all().map(n=>[n.id,n.title,n.body,!!n.archived])
        .sort((a,b)=>a[0].localeCompare(b[0]))""")


def review(js, name):
    js("""const row=[...document.querySelectorAll('.sync-conflicts .sync-row')].find(
        r=>r.textContent.includes(""" + json.dumps(name) + """));
        row.querySelector('button').click()""")
    wait(js, "document.querySelector('.sync-compare[open]')")
    assert js("return document.querySelector('.sync-compare .primary').disabled")


def choose(js, label):
    js("""[...document.querySelectorAll('.sync-compare .decisions button')].find(
        b=>b.textContent===""" + json.dumps(label) + ").click()")


def apply(js):
    js("document.querySelector('.sync-compare .primary').click()")
    wait(js, """!document.querySelector('.sync-compare') &&
        document.querySelector('.sync-state').textContent!=='Syncing…'""")
    assert not js("return m.folderSync.status"), js("return m.folderSync.status")


with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp:
    root = Path(tmp)
    folder = root / "Folder"
    folder.mkdir()
    connect = "m.folderSync.connect(" + json.dumps(str(folder)) + ",'temporary test',false,()=>true)"
    with browser(root / "A") as a, browser(root / "B") as b:
        run(a, """m.activeSpace().name='Design';m.save();
            const [file]=await m.files.add([new File(['test data'],'Sample.txt')]);
            for(const title of ['Budget','Tasks','Ideas','Travel']){
                m.canvasItems.all().push({id:'test-'+title,title,body:'Draft',
                    x:100,y:100,w:500,h:380,space:file.space});
            }
            m.canvasItems.save()""")
        sync(a, connect.replace(",false,", ",true,"))
        sync(b, connect)
        sync(a)
        for js, text in [(a, "Desktop version"), (b, "Laptop version")]:
            js("m.folderSync.pause()")
            js("""for(const n of m.canvasItems.all()){
                if(n.asset||n.title==="Ideas")n.x+= """ + ("40" if js is a else "80") + """;
                else n.body=""" + json.dumps(text) + """;
            }m.canvasItems.save()""")
        sync(a, connect)
        sync(b, connect)
        sync(a)
        assert len(drafts(a)) == 10 and drafts(a) == drafts(b)
        for js in (a, b):
            js("m.folderSync.pause()")
    with browser(root / "A") as a, browser(root / "B") as b:
        sync(a, connect)
        sync(b, connect)
        a("document.getElementById('sync-indicator').click()")
        wait(a, "document.querySelectorAll('.sync-conflicts .sync-row').length===5")
        print("PASS pending conflicts across restart")
        review(a, "Budget")
        assert a("""return [...document.querySelectorAll('.versions pre mark')].map(n=>n.textContent).sort().join('/')==='Desktop/Laptop'""")
        a("document.querySelector('.note-next').click()")
        assert a("return !!document.querySelector('.versions mark.focused')")
        choose(a, "Keep A")
        a("document.querySelector('.sync-compare footer button').click()")
        wait(a, "!document.querySelector('.sync-compare')")
        assert drafts(a) == drafts(b)
        review(a, "Budget")
        choose(a, "Merge")
        a("document.querySelector('.merge-fields textarea').value='Draft to keep'")
        b("m.canvasItems.all().find(n=>n.id==='test-Budget').body='Newer edit';m.canvasItems.save()")
        sync(b)
        a("document.querySelector('.sync-compare .primary').click()")
        wait(a, "m.canvasItems.all().some(n=>n.body==='Newer edit')")
        assert len(drafts(a)) == 10 and not any(n[3] for n in drafts(a))
        wait(a, "document.querySelector('.merge-fields textarea')?.readOnly")
        assert a("return document.querySelector('.merge-fields textarea').value==='Draft to keep'")
        a("document.querySelector('.sync-compare footer button').click()")
        wait(a, "!document.querySelector('.sync-compare')")
        print("PASS cancel and stale review preserve newer edit")
        for name, choice in [("Budget","Keep A"),("Tasks","Keep B"),("Ideas","Keep both"),
                             ("Travel","Merge"),("Sample.txt","Keep B")]:
            review(a, name)
            assert a("return document.querySelectorAll('.versions span').length===2")
            versions = a("return [...document.querySelectorAll('.sync-compare pre')].map(v=>v.textContent)")
            if name == "Ideas":
                assert a("return document.querySelector('.sync-compare p').textContent.includes('identical') && !document.querySelector('.versions mark')")
            if name == "Sample.txt":
                assert a("return document.querySelectorAll('.sync-compare .decisions button').length===3")
            choose(a, choice)
            if choice == "Merge":
                a("""document.querySelector('.merge-fields input').value='Trip';
                    document.querySelector('.merge-fields textarea').value='Combined itinerary'""")
                time.sleep(.25)
                (demo.ROOT/'dist/conflict-review.png').write_bytes(base64.b64decode(
                    a.call("WebDriver:TakeScreenshot",full=False)["value"]))
            apply(a)
            sync(b)
            sync(a)
            assert drafts(a) == drafts(b), (drafts(a),drafts(b))
            if name in ("Budget","Tasks","Travel"):
                current = next(n for n in drafts(b) if n[0]=='test-'+name)
                assert current[2] == ("Combined itinerary" if name=="Travel" else versions[int(choice=="Keep B")])
                assert not current[3]
            print("PASS",name,choice)
        assert not a("return document.querySelector('.sync-conflicts .sync-row')")
        assert not b("return document.querySelector('.sync-conflicts .sync-row')")
        assert sum(n[3] for n in drafts(a)) == 4
        assert run(b,"return new TextDecoder().decode(await m.files.read(m.canvasItems.all().find(n=>n.asset&&!n.archived).asset))")=="test data"
        assert not any(b'Combined itinerary' in f.read_bytes() for f in folder.iterdir())
        print("PASS Trash recovery, attachment readable, no pending conflicts on either device")
        # Edit the same web card independently and keep both widths.
        for js, width in [(a, 521), (b, 642)]:
            js("m.folderSync.pause()")
            js("""const tab=m.spaces.find(w=>w.name==='Design').flows[0].tabs[1];
                m.widths.set(tab,"""+str(width)+""");m.saveWidth(tab)""")
        sync(a, connect)
        assert not run(b, "return await " + connect)
        assert b("return !!m.folderSync.review"), b("return m.folderSync.status")
        b("""document.getElementById('sync-indicator').click();
          [...document.querySelectorAll('.sync-controls button')].find(x=>x.textContent==='Review changes').click()""")
        wait(b, "document.querySelector('.sync-compare[open]')")
        choose(b, "Keep both")
        apply(b)
        sync(a)
        for js in (a,b):
            widths = js("return m.spaces.find(w=>w.name==='Design').flows[0].tabs.map(t=>m.widths.get(t))")
            assert widths.count(521)==widths.count(642)==1, widths
        print("PASS keep both web cards on both profiles")
