"""Use only a fresh disposable Kivo Cloud vault. Run publish then join."""
import json, os, sys, tempfile
from pathlib import Path
from storage_test import browser, demo, run, wait

if os.getenv('KIVO_TEST_STAGE'):
    demo.EXE=Path(os.environ["KIVO_TEST_STAGE"])/"runtime/Kivo.exe"
    os.environ["XUL_APP_FILE"]=str(demo.EXE.parent/"browser/application.ini")
if sys.platform=="darwin":
    demo.EXE=demo.ROOT/"Kivo.app/Contents/MacOS/Kivo"
mode,url=sys.argv[1:]
assert mode in ('publish','join') and '/v1/smoke-' in url
demo.SITES=["https://example.invalid/"]
with tempfile.TemporaryDirectory(dir=demo.ROOT) as tmp:
    folder=Path(tmp)/"vault"
    folder.mkdir()
    with browser(Path(tmp)/"profile") as js:
        js("window.q=s=>document.querySelector(s);q('#card-settings').click();q('[aria-controls=settings-sync]').click()")
        def connect(path,create):
            return run(js,"return await m.folderSync.connect("+json.dumps(str(path))+",'fixture phrase only',"+json.dumps(create)+",()=>true)")
        def button(label):
            js("[...document.querySelectorAll('#settings-sync button')].find(b=>b.textContent.startsWith("+json.dumps(label)+")).click()")
        try:
            if mode=="publish":
                run(js,"await m.files.add([new window.File(['cloud-fixture'],'test.txt')]);")
                assert connect(folder,True)
                button("Copy to Kivo Cloud")
                wait(js,"q('#sync-review input')")
                js("q('#sync-review input').value="+json.dumps(url)+";q('#sync-review .primary').click()")
                wait(js,"q('#sync-review h2')?.textContent==='Copy and switch storage?'")
                js("q('#sync-review .primary').click()")
                wait(js,"JSON.parse(m.database.syncState).folder==="+json.dumps(url)+" && q('.sync-state').textContent==='In sync'")
                assert (folder/"kivo-sync-31.vault").is_file()
                print("PASS verified migration and source retention")
            else:
                assert connect(url,False)
                assert run(js,"const a=m.files.unique(JSON.parse(m.database.data))[0];return new TextDecoder().decode(await m.files.read(a))==='cloud-fixture'")
                print("PASS decrypted cross-device attachment")
            assert run(js,"return await m.folderSync.sync()")
        except Exception:
            print(js("return [m.folderSync.status,q('#settings-sync .sync-box')?.innerText?.slice(0,350)]"))
            raise
