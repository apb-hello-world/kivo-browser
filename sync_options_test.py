"""Preview 35. Optional signed extension roundtrip uses Mozilla's live catalog."""
import os, tempfile, json, time
from pathlib import Path
from storage_test import browser, demo, run, wait

def sync(js, cmd='m.folderSync.sync()'):
    assert run(js,'return await '+cmd),js('return m.folderSync.status')

def choose(js,category,value):
    js(f"""const s=document.getElementById('sync-provider-{category}');
        s.value='{value}';s.dispatchEvent(new Event('change'))""")
    wait(js,"!document.querySelector('#sync-provider-settings').disabled")

with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    root=Path(tmp)
    folder=root/"folder"
    folder.mkdir()
    connect="m.folderSync.connect("+json.dumps(str(folder))+",'temporary test folder',false,()=>true)"
    xpi=os.environ.get("KIVO_1PASSWORD_XPI")
    ublock=os.environ.get("KIVO_UBLOCK_XPI")
    with browser(root/"desktop") as a,browser(root/"laptop") as b:
        for js in (a,b):
            assert js("return !document.querySelector('#pins-sidebar').hidden")
        a("""Services.prefs.setCharPref('cardbrowser.navigation.behavior','Shortcut');
        Services.prefs.setIntPref('cardbrowser.sleepMinutes',19);
        Services.prefs.setBoolPref('cardbrowser.gridSnap',false);
        const c=document.createElementNS('http://www.w3.org/1999/xhtml','canvas');
        c.width=c.height=16;c.getContext('2d').fillRect(0,0,16,16);
        gBrowser.setIcon(m.flows[0].tabs[0],c.toDataURL());m.storageChanged()""")
        first=a('return m.identity(m.flows[0].tabs[0])')
        if xpi:
            a.call('Addon:Install',path=str(Path(xpi).resolve()),temporary=False)
            if ublock: a.call('Addon:Install',path=str(Path(ublock).resolve()),temporary=False)
            choose(a,"extensions","kivo")
            print("eligible",run(a,"return await m.syncOptions.inventory()"))
        sync(a,connect.replace(",false,",",true,"))
        sync(b,connect)
        b("window.peer=m.spaces.flatMap(w=>w.flows.flatMap(f=>f.tabs)).find(t=>m.identity(t)==="+json.dumps(first)+")")
        assert b("return window.peer.hasAttribute('pending') && window.peer.getAttribute('image')?.startsWith('data:image/png')"),b("return [window.peer.hasAttribute('pending'),window.peer.getAttribute('image')?.slice(0,40)]")
        assert b("return !Services.prefs.getBoolPref('cardbrowser.gridSnap',true) && document.querySelector('#pins-sidebar').hidden && Services.prefs.getIntPref('cardbrowser.sleepMinutes',30)!==19")
        print("PASS default sidebar, imported settings and sleeping favicon")
        b("Services.prefs.setCharPref('cardbrowser.navigation.behavior','Always open')")
        sync(b)
        sync(a)
        assert a("return !document.querySelector('#pins-sidebar').hidden")
        choose(b,"settings","off")
        b("Services.prefs.setCharPref('cardbrowser.navigation.behavior','Auto-hide')")
        sync(b)
        sync(a)
        assert a("return Services.prefs.getCharPref('cardbrowser.navigation.behavior')==='Always open'")
        choose(b,"settings","kivo")
        assert b("return !document.querySelector('#pins-sidebar').hidden")
        print("PASS preference round trip, local opt out and rejoin")
        if xpi:
            b("Services.prefs.setStringPref('extensions.getAddons.get.url','https://services.addons.mozilla.org/api/v4/addons/search/?guid=%IDS%&lang=%LOCALE%');document.getElementById('card-settings').click();document.querySelector('[aria-controls=settings-sync]').click()")
            choose(b,"extensions","kivo")
            assert b("return !document.getElementById('sync-review-extensions').hidden")
            b("document.getElementById('sync-review-extensions').click()")
            prompts=[]
            for _ in range(300):
                title=b("return document.querySelector('#sync-review h2')?.textContent")
                if title and title not in prompts:
                    print(title)
                    assert '1Password' in title or 'uBlock Origin' in title
                    prompts.append(title)
                    b("document.querySelector('#sync-review .primary').click()")
                if b("return !document.querySelector('#sync-provider-extensions').disabled"):break
                time.sleep(.15)
            ids=run(b,"return await m.syncOptions.inventory()")
            assert '{d634138d-c276-4fc8-924b-40a0ea21d284}' in ids,ids
            if ublock: assert 'uBlock0@raymondhill.net' in ids,ids
            assert len(prompts)==(2 if ublock else 1)
            print("PASS Mozilla signed extension installation")
            b("Services.prefs.setStringPref('services.sync.username','test@example.invalid');Services.prefs.setBoolPref('services.sync.engine.addons',true)")
            assert run(b,"return await m.syncOptions.inventory()") is None
            print("PASS Firefox provider blocks Kivo extension sync")
