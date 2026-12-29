"""Two independent headless processes, two SQLite profiles, one throwaway folder."""
from storage_test import browser, demo, wait, run
from pathlib import Path
import json, tempfile, time

def check(js, expression="m.folderSync.sync()"):
    assert run(js,"return await "+expression),js("return [m.folderSync.status,m.storageError,Services.console.getMessageArray().filter(x=>/Kivo Sync/.test(x.message)).slice(-3).map(x=>x.message.slice(0,200))]")

def notes(js):
    return sorted(js("return m.canvasItems.all().map(n=>n.title+' '+n.body)"))

with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    root=Path(tmp)
    shared=root/'folder'
    shared.mkdir()
    def connect(create=False,password="temporary test phrase"):
        return "m.folderSync.connect("+json.dumps(str(shared))+","+json.dumps(password)+","+json.dumps(create)+",()=>true)"
    with browser(root/'desktop') as a,browser(root/'laptop') as b:
        a("""document.getElementById('card-settings').click();
          document.querySelector('[aria-controls=settings-sync]').click()""")
        assert a("return document.querySelector('#settings-sync').offsetWidth>0")
        a("document.querySelector('#card-options').hidePopover()")
        run(a,"""m.activeSpace().name='Desktop test';
          m.activeSpace().free=true;
          m.togglePin(m.flows[0].tabs[0]);m.toggleFavorite(m.flows[0].tabs[0]);
          m.logActivity('Test sync','sample entry');
          m.coordinates.set(m.flows[0].tabs[1],{x:123,y:321});
          m.save();
          const file=new window.File(['private-content-123'],'confidential.txt');
          const [n]=await m.files.add([file]);
          const target=m.identity(m.flows[0].tabs[1]);
          const route=[['shared-note',target].sort().join('/'),{from:'shared-note',runs:[
            {vertical:false,fraction:.5},{vertical:true,value:2200},{vertical:false,fraction:.5}]}];
          const {SessionStore}=ChromeUtils.importESModule("moz-src:///browser/components/sessionstore/SessionStore.sys.mjs");
          SessionStore.setCustomWindowValue(window,"kivo-connection-bends-v1",JSON.stringify([route]));
          m.receiveRoutes([route]);
          n.flow=m.flows[0].id;
          m.flows[0].cardGroups=[{id:"test-group",name:"Research",color:"#ffb472",icon:"folder",
            fold:false,side:true,ids:["p:"+target,"n:shared-note"]}];
          m.canvasItems.all().push({id:'shared-note',flow:n.flow,title:'Original',body:'private-body-123 [Go](kivo:card:'+target+')',
            x:100,y:120,w:400,h:300,space:n.space});
          m.canvasItems.save()""")
        b("m.activeSpace().name='Laptop test';m.save()")
        run(a,"await m.database.rememberNote('shared-note','Original','private-history-123')")
        check(a,connect(True))
        assert not run(b,"return await "+connect(password='wrong password'))
        assert b("return m.spaces.length===1")
        # A partial folder copy must not apply a workspace or publish a peer.
        asset=next(shared.glob("*.asset"))
        original=asset.read_bytes()
        try:
            for incomplete in (original[:-1],original+b"X"):
                asset.write_bytes(incomplete)
                assert not run(b,"return await "+connect())
                assert b("return m.spaces.length===1 && !m.database.syncState && !m.canvasItems.all().length")
                assert len(list(shared.glob("*.replica")))==1
        finally:
            asset.write_bytes(original)
        print("PASS incomplete and oversized attachments left the joining profile unchanged")
        b("window.gBrowser.tabpanels.style.maxWidth='740px';window.gBrowser.tabpanels.style.maxHeight='500px'")
        for accept in (False,True):
            b("window.joinResult=null;"+connect().replace(",()=>true)",")")+".then(ok=>window.joinResult=ok)")
            wait(b,"!!document.querySelector('#sync-review[open]')")
            assert b("return document.querySelectorAll('#sync-review .sync-list strong').length===2")
            b("document.querySelector('#sync-review footer "+("button.primary" if accept else "button:first-child")+"').click()")
            wait(b,"window.joinResult!==null")
            assert b("return window.joinResult") == accept,b("return m.folderSync.status")
            if not accept: assert b("return m.spaces.length===1")
        b("m.switchSpace(m.spaces.find(w=>w.name==='Desktop test'))")
        wait(b,"m.activeSpace().name==='Desktop test'")
        deck="return [window.gBrowser.tabpanels.clientWidth,window.gBrowser.tabpanels.clientHeight]"
        board="return m.board().map(({x,y,w,h})=>[x,y,w,h])"
        assert a(deck)!=b(deck),(a(deck),b(deck))
        assert a(board)==b(board) and a(board),(a(board),b(board))
        print("Merge modal cancel and accept, identical freeform geometry",a(deck),b(deck),a(board))
        path="""m.drawLines(m.board().map(({t,x,y,w,h})=>[t,{x,y,w,h}]),{x:0,y:0,zoom:1});
          return document.querySelector('#connection-lines .note-reference')?.getAttribute('d')"""
        first,second=a(path),b(path)
        assert first and first==second and '2200' in first,(first,second)
        print("Identical note connector with saved bend",first)
        check(a)
        print("Joined",a("return m.spaces.map(w=>w.name)"),b("return m.spaces.map(w=>w.name)"))
        assert a("return m.spaces.length") == b("return m.spaces.length")==2
        assert notes(a)==notes(b)
        revisions="return (await m.database.noteVersions('shared-note')).map(v=>v.body)"
        assert run(b,revisions)==['private-history-123']
        for js,value in ((a,'desktop version'),(b,'laptop version')):
            run(js,"await m.database.rememberNote('shared-note','Original',"+json.dumps(value)+")")
        check(a)
        check(b)
        check(a)
        check(b)
        assert run(a,revisions)==run(b,revisions)
        assert sorted(run(a,revisions))==['desktop version','laptop version','private-history-123']
        assert notes(a)==notes(b)
        print("PASS encrypted history, independent revisions, deduplication and unchanged draft")
        assert b("""const f=m.flows[0],g=f.cardGroups?.[0];
          return g?.name==="Research" && g.side && m.cardGroups.groupOf(m.noteBoxes().find(n=>!n.asset))===g &&
            f.tabs.some(t=>m.cardGroups.groupOf(t)===g)""")
        assert b("return m.noteBoxes().length===2 && m.noteBoxes().every(n=>m.canvasItems.itemFlow(n)===m.flows[0])")
        b("m.canvasItems.assign(m.noteBoxes().find(n=>!n.asset),null)")
        check(b)
        check(a)
        assert a("return !m.noteBoxes().find(n=>!n.asset).flow")
        for js in (a,b):
            assert js("return m.spaces.every(w=>w.flows.filter(f=>f.unassigned).length===1 && w.flows.at(-1).unassigned)")
        a("""const loose=m.flows.at(-1);
          loose.accent='#8844ff';m.moveCard(m.flows[0].tabs[2],loose);m.save()""")
        check(a)
        check(b)
        assert b("return m.flows.at(-1).tabs.length===1 && m.flows.at(-1).accent==='#8844ff'")
        b("m.moveCard(m.flows.at(-1).tabs[0],m.flows[0])")
        check(b)
        check(a)
        assert a("return !m.flows.at(-1).tabs.length")
        print("Unassigned destinations, accent and web page moves synced both ways")
        assert run(b,"return new TextDecoder().decode(await m.files.read(m.canvasItems.all().find(n=>n.asset).asset))")=="private-content-123"
        assert b("return m.coordinates.get(m.spaces.find(w=>w.name==='Desktop test').flows[0].tabs[1]).x===123")
        assert b("return JSON.parse(m.database.data).history.some(e=>e.title==='Test sync')")
        assert b("return JSON.parse(m.database.data).spaces.flatMap(w=>w.flows[0].pages).some(p=>p.pin && p.favorite)")
        for f in shared.iterdir():
            for token in (b'private-history-123',b'private-body-123',b'Desktop test',b'private-content-123',b'example.invalid',b'confidential.txt',b'temporary test phrase'):
                assert token not in f.read_bytes()
        print("Merged both directions, encrypted files, passphrase rejection and layout OK")
        b("m.folderSync.pause()")
        for js,body in ((a,'edit one'),(b,'edit two')):
            js("m.canvasItems.all().find(n=>n.id==='shared-note').body="+json.dumps(body)+";m.canvasItems.save()")
        check(a)
        check(b,connect())
        check(a)
        check(b)
        print("Conflict results",notes(a),notes(b))
        assert notes(a)==notes(b) and len(notes(a))==3
        assert all(any(x in n for n in notes(a)) for x in ('edit one','edit two'))
        a("m.canvasItems.trash(m.canvasItems.all().find(n=>n.asset))")
        check(a)
        check(b)
        assert b("return m.canvasItems.all().some(n=>n.asset && n.archived)")
        # Restore the exact attachment from the other writer, without
        # creating a new card or replacing its contents.
        identity=a("return m.canvasItems.all().find(n=>n.asset).id")
        b("m.switchSpace(m.spaces.find(w=>w.name==='Desktop test'))")
        b("m.canvasItems.bulk(m.canvasItems.all().filter(n=>n.asset),'restore')")
        assert b("return m.canvasItems.all().some(n=>n.asset && !n.archived)")
        check(b)
        check(a)
        assert a("return m.canvasItems.all().find(n=>n.asset&&!n.archived)?.id")==identity
        assert run(a,"return new TextDecoder().decode(await m.files.read(m.canvasItems.all().find(n=>n.asset).asset))")=="private-content-123"
        a("m.canvasItems.trash(m.canvasItems.all().find(n=>n.asset))")
        check(a)
        check(b)
        print("PASS cross-device file Trash and restore with original identity and bytes")
        run(a,"""const items=m.canvasItems;
          items.all().push({id:'purge-check',space:m.activeSpace().id,title:'Disposable',
            body:'new text',x:0,y:0,w:300,h:200});
          items.save();
          await m.database.rememberNote('purge-check','Disposable','before edit')""")
        check(a)
        check(b)
        versions="return (await m.database.noteVersions('purge-check')).map(v=>v.body)"
        assert run(b,versions)==['before edit']
        a("m.canvasItems.trash(m.canvasItems.all().find(n=>n.id==='purge-check'))")
        check(a)
        check(b)
        assert run(b,versions)==['before edit']
        b("m.canvasItems.bulk(m.canvasItems.all().filter(n=>n.id==='purge-check'),'purge')")
        check(b)
        check(a)
        assert not a("return m.canvasItems.all().some(n=>n.id==='purge-check')")
        assert run(a,versions)==[] and run(b,versions)==[]
        assert run(a,revisions)
        print("PASS remote permanent deletion removes only the purged note's versions")
        b("m.spaces.find(w=>w.name==='Desktop test').flows[0].name='Auto sync';m.save()")
        for _ in range(60):
            if a("return m.spaces.find(w=>w.name==='Desktop test').flows[0].name==='Auto sync'"):break
            time.sleep(.5)
        else: raise AssertionError([js('return m.folderSync.status') for js in (a,b)])
        print("Automatic sync, offline edits and Trash OK")
        selected=a("return m.identity(window.gBrowser.selectedTab)")
        a("m.folderSync.pause();window.selectedWork=gBrowser.selectedTab;m.protectRemoteClose=t=>t===window.selectedWork")
        b("window.gBrowser.removeTab(m.spaces.flatMap(w=>w.flows[0].tabs).find(t=>m.identity(t)==="+json.dumps(selected)+"),{animate:false})")
        time.sleep(.4)
        check(b)
        # A closure on the very first pass after unlocking used to hide every
        # device and leave the only way to resolve the closure in Settings.
        check(a,connect())
        assert a("return !m.folderSync.review && gBrowser.selectedTab===window.selectedWork")
        wait(a,"document.querySelector('#pins-sidebar #sync-close-notice')")
        assert a("return m.folderSync.devices().length===1")
        a("m.activeSpace().name='Renamed while pending';m.save()")
        check(a)
        check(b)
        assert b("return m.spaces.some(w=>w.name==='Renamed while pending')")
        assert not b("return m.spaces.flatMap(w=>w.flows[0].tabs).some(t=>m.identity(t)==="+json.dumps(selected)+")")
        print("PASS workspace edits during a pending remote close on unlock")
        a("""[...document.querySelectorAll('#sync-close-notice button')].find(x=>x.textContent==='Keep everywhere').click()""")
        wait(a,"!document.querySelector('#sync-close-notice')")
        wait(a,"document.querySelector('.sync-state').textContent==='Review conflicts' && !m.folderSync.review")
        assert not a("return !!document.querySelector('#sync-close-notice')")
        assert not a("return m.folderSync.status")
        check(b)
        assert b("return m.spaces.flatMap(w=>w.flows[0].tabs).some(t=>m.identity(t)==="+json.dumps(selected)+")")
        print("PASS Keep everywhere restored the protected card")
        a("m.folderSync.pause()")
        b("m.folderSync.pause()")
    with browser(root/'laptop') as b:
        check(b,connect())
        assert len(notes(b))==3
        b("m.folderSync.pause()")
        before=notes(b)
        bad=next(shared.glob('*.replica'))
        data=bytearray(bad.read_bytes())
        data[-1]^=1
        bad.write_bytes(data)
        assert not run(b,"return await "+connect())
        assert notes(b)==before
        print("Restart and damaged replica rejection OK")
