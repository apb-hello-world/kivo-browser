"""Rejoin a previously synced workspace whose name changed on the other device."""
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
    root = Path(tmp)
    folder = root / "shared"
    folder.mkdir()
    connect = "m.folderSync.connect("+json.dumps(str(folder))+",'rejoin fixture pass',"
    with browser(root/"desktop") as a, browser(root/"laptop") as b:
        a("m.activeSpace().name='Original';m.save()")
        assert run(a, "return await "+connect+"true,()=>true)")
        assert run(b, "return await "+connect+"false,()=>true)")
        b("""window.q=s=>document.querySelector(s);q('#sync-indicator').click();
            [...document.querySelectorAll('#settings-sync button')].find(x=>x.textContent.startsWith('Disconnect storage')).click()""")
        wait(b, "q('#sync-review .primary')")
        b("q('#sync-review .primary').click()")
        wait(b, "q('.sync-state').textContent==='Not connected'")
        a("m.activeSpace().name='Desktop version';m.save()")
        assert run(a, "return await m.folderSync.sync()")
        a("m.folderSync.pause()")
        for cancel in (True, False):
            b("window.done=null;"+connect+"false).then(ok=>window.done=ok)")
            wait(b, "q('.sync-compare[open]') || window.done!==null")
            assert b("return !!q('.sync-compare[open]')"), b("return m.folderSync.status")
            if cancel:
                b("q('.sync-compare footer button').click()")
                wait(b, "window.done===false")
                assert b("return !JSON.parse(m.database.syncState) && m.spaces.some(w=>w.name==='Original')")
                continue
            for i in range(12):
                if b("return !q('.sync-compare[open]')"):
                    break
                b("""[...q('.decisions').children].find(x=>x.textContent==='Use other version').click();
                     window.previous=q('.sync-compare');q('.sync-compare .primary').click()""")
                wait(b, "q('#sync-review[open]') && q('#sync-review')!==window.previous || window.done!==null")
            assert b("return q('#sync-review h2')?.textContent==='Review Kivo Sync'"), b("return m.folderSync.status")
            b("q('#sync-review .primary').click()")
            wait(b,"window.done!==null")
            assert b("return window.done && m.spaces.some(w=>w.name==='Desktop version')"), b("return m.folderSync.status")
            print("PASS reconnect, cancel without changes, review differences and finish merge")
