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
        Services.prefs.setBoolPref('cardbrowser.keepPinnedAwake',true);
        Services.prefs.setBoolPref('cardbrowser.gridSnap',false);
        const c=document.createElementNS('http://www.w3.org/1999/xhtml','canvas');
        c.width=c.height=128;
        const ctx=c.getContext('2d'), pixels=ctx.createImageData(128,128);
        crypto.getRandomValues(pixels.data);
        ctx.putImageData(pixels,0,0);
        if(c.toDataURL().length<=32768) throw Error('Expected large test icon');
        gBrowser.setIcon(m.flows[0].tabs[1],c.toDataURL());
        const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="red"/></svg>';
        gBrowser.setIcon(m.flows[0].tabs[0],"data:image/svg+xml;base64,"+btoa(svg));
        m.storageChanged()""")
        first=a('return m.identity(m.flows[0].tabs[0])')
        wait(a,"JSON.parse(m.database.data).spaces[0].flows[0].pages[0].icon?.startsWith('data:image/png')")
        wait(a,"m.safeIcon(JSON.parse(m.database.data).spaces[0].flows[0].pages[1].icon)")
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
        assert a("return m.keepPinnedAwake()") and not b("return m.keepPinnedAwake()")
        assert b("""const s=document.querySelector('.sync-activity:not(.sync-group) summary');
          s.click();
          return s.parentNode.open && Number(s.querySelector('span').textContent)>0 &&
            parseFloat(getComputedStyle(document.querySelector('.sync-providers .dialog-field')).paddingLeft)>=8""")
        print("PASS sidebar, activity disclosure, settings padding and sleeping SVG converted to PNG")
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
            def review():
                for _ in range(350):
                    if b("return document.querySelector('#sync-review .extension-bar input')?.disabled===false"): break
                    time.sleep(.1)
                titles=b("return [...document.querySelectorAll('.extension-option strong')].map(n=>n.textContent)")
                print(titles)
                assert any("1Password" in t for t in titles)
                assert not ublock or any("uBlock Origin" in t for t in titles)
                assert b("return document.querySelector('#sync-review .primary').disabled && document.querySelectorAll('.extension-option details').length==="+str(len(titles)))
                b("document.querySelector('#sync-review .extension-bar input').click()")
                assert b("return !document.querySelector('#sync-review .primary').disabled && !document.querySelector('.extension-option input:not(:checked)')")
            review()
            b("document.querySelector('#sync-review footer button:not(.primary)').click()")
            wait(b,"!document.querySelector('#sync-provider-extensions').disabled")
            assert not run(b,"return await m.syncOptions.inventory()")
            print("PASS cancel")
            b("document.getElementById('sync-review-extensions').click()")
            review()
            if ublock:
                b("document.querySelector('.extension-option input').click()")
                assert b("return document.querySelector('.extension-bar input').indeterminate")
                if not os.environ.get("KIVO_TEST_SUBSET"):
                    b("document.querySelector('.extension-bar input').click()")
            b("document.querySelector('#sync-review .primary').click()")
            wait(b,"!document.querySelector('#sync-provider-extensions').disabled")
            if ublock and os.environ.get("KIVO_TEST_SUBSET"):
                assert len(run(b,"return await m.syncOptions.inventory()"))==1
                print("PASS subset")
                b("document.getElementById('sync-review-extensions').click()")
                wait(b,"document.querySelectorAll('.extension-option details').length===1")
                b("document.querySelector('.extension-option input').click();document.querySelector('#sync-review .primary').click()")
                wait(b,"!document.querySelector('#sync-provider-extensions').disabled")
            ids=run(b,"return await m.syncOptions.inventory()")
            assert '{d634138d-c276-4fc8-924b-40a0ea21d284}' in ids,ids
            if ublock: assert 'uBlock0@raymondhill.net' in ids,ids
            print("PASS Mozilla signed extension installation")
            b("Services.prefs.setStringPref('services.sync.username','test@example.invalid');Services.prefs.setBoolPref('services.sync.engine.addons',true)")
            assert run(b,"return await m.syncOptions.inventory()") is None
            print("PASS Firefox provider blocks Kivo extension sync")
