"""One approval covers an uncomplicated Library opt-in during setup."""
import json
import tempfile
from pathlib import Path
from storage_test import browser, demo, wait

demo.SITES = ["https://example.invalid/"]
with tempfile.TemporaryDirectory(dir=demo.ROOT) as tmp:
    root = Path(tmp)
    vault = root / "vault"
    vault.mkdir()
    with browser(root / "setup") as js:
        js("window.q=s=>document.querySelector(s);q('#sync-indicator').click()")
        js("window.joined=null;m.folderSync.connect("+json.dumps(str(vault))+
           ",'guided setup fixture',true).then(value=>window.joined=value)")
        wait(js, "q('#sync-review .remember-device input')")
        assert js("""const inputs=Array.from(document.querySelectorAll('#sync-review .remember-device input'));
          return inputs.length===3 && inputs.every(i=>i.checked)""")
        js("q('#sync-review .primary').click()")
        wait(js, "window.joined!==null || q('.library-review')")
        assert js("return window.joined && !q('.library-review') && m.syncOptions.enabled().slice(0,3).every(Boolean)"), js("return m.folderSync.status")
        assert js("return m.syncOptions.historyEnabled()")
        print("PASS single review for guided setup with no ambiguous Library matches")
