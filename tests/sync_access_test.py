"""Check platform-backed automatic unlock with a disposable vault and profile."""
import json
import sys
import tempfile
from pathlib import Path
from storage_test import browser, demo, run, wait

if sys.platform == "darwin":
    demo.EXE = demo.ROOT / "Kivo.app/Contents/MacOS/Kivo"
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
    with browser(profile) as js:
        wait(js, ready)
        js("document.getElementById('sync-indicator').click()")
        js("[...document.querySelectorAll('#settings-sync button')].find(b=>b.textContent==='Forget saved key').click()")
        wait(js, "document.querySelector('#settings-sync').textContent.includes('Unlock or pair again')")
        assert not run(js, "return await Cc['@mozilla.org/security/oskeystore;1'].getService(Ci.nsIOSKeyStore).asyncSecretAvailable("+json.dumps(label)+")")
        print("PASS native key storage, automatic unlock on restart and key removal")
