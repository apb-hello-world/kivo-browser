"""Exercise vault copies, retention and readable export in disposable profiles."""
import json
from pathlib import Path
import sys
import tempfile
from storage_test import browser, demo, run, wait

if sys.platform=="darwin":
    demo.EXE=demo.ROOT/"Kivo.app/Contents/MacOS/Kivo"
demo.PREFS+='user_pref("cardbrowser.firstFlight.v1", true);\n'
demo.SITES=["https://example.invalid/test"]
phrase="temporary vault passphrase"
j=json.dumps

with tempfile.TemporaryDirectory(dir=demo.ROOT) as tmp:
    root=Path(tmp)
    vault=root/"vault"
    copies=root/"copies"
    vault.mkdir()
    copies.mkdir()
    with browser(root/"first") as js:
        run(js,"await m.files.add([new window.File(['private fixture'],'test.txt')]);")
        assert run(js,"return await m.folderSync.connect("+j(str(vault))+","+j(phrase)+",true,()=>true)")
        js("""
          window.pref='kivo.localSync.backups.'+JSON.parse(m.database.syncState).vault;
          window.cfg=()=>JSON.parse(Services.prefs.getStringPref(pref));
          window.saveCfg=c=>Services.prefs.setStringPref(pref,JSON.stringify(c));
          saveCfg({keep:1,enabled:true,copies:[],folder:"""+j(str(copies))+"""});
          document.getElementById('card-settings').click();
          document.querySelector('[aria-controls=settings-backups]').click();
          window.backupNow=()=>[...document.querySelectorAll('#settings-backups button')].find(b=>b.textContent.startsWith('Back up sync')).click();
        """)
        # Automatic sync polls every ten seconds. Allow two full cycles.
        for _ in range(3):
            try:
                wait(js,"cfg().last||cfg().failed")
                break
            except AssertionError:
                continue
        assert js("return !!cfg().last"),js("return cfg()")
        original=next(copies.glob("*.kivovault"))
        assert b"private fixture" not in original.read_bytes()
        unrelated=copies/"other.kivovault"
        unrelated.write_bytes(b"keep")
        js("backupNow()")
        wait(js,"cfg().failed||cfg().copies[0]!=="+j(original.name))
        wait(js,"!document.querySelector('#settings-backups button').disabled")
        assert not original.exists() and unrelated.read_bytes()==b"keep"
        path=copies/js("return cfg().copies[0]")
        assert path.is_file()
        js("saveCfg({...cfg(),folder:cfg().folder+'/missing'});backupNow()")
        wait(js,"cfg().failed>0")
        assert not (copies/"missing").exists()
        assert path.is_file() and js("return document.querySelector('.sync-state').textContent==='In sync'")
        print("PASS automatic backup, manual rotation and failed destination")
        export=Path(run(js,"return await m.backup.exportData("+j(tmp)+")"))
        data=json.loads((export/"kivo.json").read_text(encoding="utf8"))
        assert data["spaces"] and "library" in data and phrase not in j(data)
        assert (export/next(iter(data["attachmentFiles"].values()))).read_bytes()==b"private fixture"
        print("PASS readable profile and original attachment")
    with browser(root/"new") as js:
        damaged=root/"bad.kivovault"
        contents=bytearray(path.read_bytes())
        contents[110]^=1
        damaged.write_bytes(contents)
        for candidate,key in [(path,"wrong"),(damaged,phrase)]:
            assert run(js,"try{await m.vaultBackups.restore("+j(str(candidate))+","+j(key)+","+j(tmp)+");return false;}catch{return true;}")
            assert not list(root.glob("Kivo-restored-*"))
        recovered=run(js,"return await m.vaultBackups.restore("+j(str(path))+","+j(phrase)+","+j(tmp)+")")
        assert run(js,"return await m.folderSync.connect("+j(recovered)+","+j(phrase)+",false,()=>true)"),js("return m.folderSync.status")
        assert run(js,"const a=m.files.unique(JSON.parse(m.database.data))[0];return new TextDecoder().decode(await m.files.read(a))==='private fixture'")
        print("PASS wrong key, damage rejection and restored independent vault with attachment")
