"""Preview 33 on Windows. A disposable profile and its own Credential Manager label."""
from storage_test import browser, demo, run, wait
from pathlib import Path
import tempfile, json, time, base64

with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    root=Path(tmp)
    shared=root/"Shared"
    shared.mkdir()
    profile=root/"test"
    phrase="temporary preview 33 test phrase"
    connect="m.folderSync.connect("+json.dumps(str(shared))+","+json.dumps(phrase)+",true,()=>true,true)"
    label=None
    ready="document.querySelector('.sync-state').textContent==='In sync'"
    try:
        with browser(profile) as js:
            js("window.resizeTo(1010,750)")
            ok=run(js,"return await "+connect)
            label=js("const c=JSON.parse(m.database.syncState);return 'Kivo Sync '+c.vault+' '+c.device")
            assert ok,js("return m.folderSync.status")
            assert js("""const pins=document.getElementById('pins-button'), sync=document.getElementById('sync-indicator');
              const a=getComputedStyle(pins), b=getComputedStyle(sync);
              return pins.nextElementSibling===sync && sync.nextElementSibling.id==='card-shortcuts' &&
                sync.offsetWidth>0 && pins.getBoundingClientRect().right < sync.getBoundingClientRect().left &&
                ['width','height','backgroundColor','borderTopColor','borderTopWidth','borderRadius'].every(k=>a[k]===b[k])""")
            print("PASS Sync button position and styling match pinned cards")
            js("document.getElementById('sync-indicator').click()")
            wait(js,"document.querySelector('#settings-sync').offsetWidth>0")
            js("""const field=document.querySelector('#settings-sync input');
            field.value='Desktop lab';field.dispatchEvent(new Event('change'))""")
            wait(js,ready)
            time.sleep(.3)
            (demo.ROOT/'dist/sync33.png').write_bytes(base64.b64decode(js.call("WebDriver:TakeScreenshot",full=False)["value"]))
            assert js("return document.querySelector('#settings-sync').textContent.includes('Remembered on')")
            assert all(b'Desktop lab' not in p.read_bytes() for p in shared.iterdir())
        assert phrase.encode() not in (profile/'prefs.js').read_bytes()
        with browser(profile) as js:
            wait(js,ready)
            print("PASS Windows automatic unlock on restart")
            original=next(shared.glob("*.replica"))
            earlier=original.read_bytes()
            conflict=shared/"provider conflict.replica"
            conflict.write_bytes(original.read_bytes())
            assert not run(js,"return await m.folderSync.sync()")
            assert "copy" in js("return m.folderSync.status")
            conflict.rename(root/"quarantined")
            shared.rename(root/"offline")
            js("m.activeSpace().name='Offline change';m.save()")
            assert not run(js,"return await m.folderSync.sync()")
            assert not shared.exists()
            (root/"offline").rename(shared)
            assert run(js,"return await m.folderSync.sync()")
            assert js("return m.activeSpace().name==='Offline change'")
            print("PASS duplicate detection and missing folder recovery")
            assert original.read_bytes()!=earlier
            original.write_bytes(earlier)
            assert run(js,"return await m.folderSync.sync()")
            assert js("return m.activeSpace().name==='Offline change'")
            assert original.read_bytes()!=earlier
            print("PASS stale local replica repaired")
            js("m.folderSync.pause()")
        with browser(profile) as js:
            time.sleep(.6)
            assert js("return !m.database.syncOwner && document.querySelector('.sync-state').textContent==='Paused'")
            assert run(js,"return await m.folderSync.resume()")
            js("""document.getElementById('sync-indicator').click();
              [...document.querySelectorAll('#settings-sync button')].find(b=>b.textContent==='Forget this device').click()""")
            wait(js,"document.querySelector('#settings-sync').textContent.includes('Passphrase required')")
            assert not run(js,"return await Cc['@mozilla.org/security/oskeystore;1'].getService(Ci.nsIOSKeyStore).asyncSecretAvailable("+json.dumps(label)+")")
            label=None
        with browser(profile) as js:
            time.sleep(.6)
            assert js("return !m.database.syncOwner && document.querySelector('.sync-state').textContent==='Locked'")
            print("PASS persistent pause, resume and forget")
            js("""document.getElementById('sync-indicator').click();
              [...document.querySelectorAll('#settings-sync button')].find(b=>b.textContent.startsWith('Use passphrase')).click()""")
            wait(js,"document.querySelector('#sync-password[open]')")
            assert js("return !document.querySelector('#sync-password input[type=checkbox]').checked")
            js("document.querySelector('#sync-password input').value="+json.dumps(phrase)+";document.querySelector('#sync-password form').requestSubmit()")
            wait(js,ready)
        with browser(profile) as js:
            time.sleep(.6)
            assert js("return !m.database.syncOwner && document.querySelector('.sync-state').textContent==='Locked'")
            print("PASS manual passphrase unlock stays session-only")
    finally:
        if label:
            with browser(root/'cleanup') as js:
                run(js,"""const store=Cc['@mozilla.org/security/oskeystore;1'].getService(Ci.nsIOSKeyStore);
                  const label="""+json.dumps(label)+""";
                  if(await store.asyncSecretAvailable(label))await store.asyncDeleteSecret(label);""")
