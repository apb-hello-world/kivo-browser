"""Check platform-backed automatic unlock with a disposable vault and profile."""
import json
import tempfile
from pathlib import Path
from storage_test import browser, demo, run, wait

demo.SITES = ["https://example.invalid/"]
demo.PREFS += 'user_pref("cardbrowser.firstFlight.v1",true);\n'
with tempfile.TemporaryDirectory(dir=demo.ROOT) as tmp:
    profile = Path(tmp) / "check"
    vault = Path(tmp) / "vault"
    vault.mkdir()
    ready = "document.querySelector('.sync-state').textContent==='In sync'"
    with browser(profile) as js:
        assert run(js, "return await m.folderSync.connect("+json.dumps(str(vault))+
                   ", 'temporary test vault', true, ()=>true, true)"), js("return m.folderSync.status")
        label = js("const c=JSON.parse(m.database.syncState);return 'Kivo Sync '+c.vault+' '+c.device")
    store = "const store=Cc['@mozilla.org/security/oskeystore;1'].getService(Ci.nsIOSKeyStore);"
    store += "const label="+json.dumps(label)+";"
    try:
        assert b"temporary test vault" not in (profile/"prefs.js").read_bytes()
        with browser(profile) as js:
            wait(js, ready)
            js("m.folderSync.pause()")
        with browser(profile) as js:
            wait(js, "document.querySelector('.sync-state').textContent==='Paused'")
            assert js("return !m.database.syncOwner")
            assert run(js, store+"return await store.asyncSecretAvailable(label)")
            assert run(js, "return await m.folderSync.resume()")
            wait(js, ready)
            js("document.getElementById('sync-indicator').click()")
            js("[...document.querySelectorAll('#settings-sync button')].find(b=>b.textContent==='Forget saved key').click()")
            # Forget disables automatic unlock. The current session stays active.
            wait(js, "document.querySelector('#settings-sync').textContent.includes('Unlock or pair again')")
            wait(js, ready)
            assert not run(js, store+"return await store.asyncSecretAvailable(label)")
            assert not js("return Services.prefs.prefHasUserValue("+json.dumps("kivo.localSync."+label)+")")
        with browser(profile) as js:
            wait(js, "document.querySelector('.sync-state').textContent==='Locked'")
            assert js("return !m.database.syncOwner")
        print("PASS automatic unlock, persistent pause, resume and key removal across restarts")
    finally:
        with browser(Path(tmp)/"cleanup") as js:
            run(js, store+"if(await store.asyncSecretAvailable(label))await store.asyncDeleteSecret(label);")
