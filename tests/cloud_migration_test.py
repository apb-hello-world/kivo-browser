"""Use only disposable /v1/smoke-* vaults. Read invitations privately from stdin."""
import json
import os
import sys
import tempfile
from pathlib import Path
from storage_test import browser, demo, run, wait

if sys.platform == "darwin":
    demo.EXE = demo.ROOT / "Kivo.app/Contents/MacOS/Kivo"
elif os.getenv("KIVO_TEST_STAGE"):
    demo.EXE = Path(os.environ["KIVO_TEST_STAGE"]) / "runtime/Kivo.exe"
    os.environ["XUL_APP_FILE"] = str(demo.EXE.parent / "browser/application.ini")
demo.SITES = ["https://example.invalid/"]
demo.PREFS += 'user_pref("cardbrowser.firstFlight.v1",true);\n'
mode, url = sys.argv[1:]
assert mode in ("publish", "join") and "/v1/smoke-" in url
ready = "q('.sync-state').textContent==='In sync'"


def settings(js):
    js("window.q=s=>document.querySelector(s);q('#sync-indicator').click()")


def button(js, label):
    js("[...document.querySelectorAll('#settings-sync button')].find(b=>b.textContent.startsWith("+json.dumps(label)+")).click()")


def enroll(js, path):
    wait(js, "q('#sync-review input[type=url]')")
    invitation = input().strip()
    assert len(invitation) == 43
    js.call("WebDriver:ExecuteScript", script="""
        document.querySelector('#sync-review input[type=url]').value=arguments[0];
        document.querySelector('#sync-review input[type=password]').value=arguments[1];
        document.querySelector('#sync-review .primary').click()
    """, args=[path, invitation], newSandbox=True)


def migrate(js, path, label):
    button(js, label)
    enroll(js, path)
    wait(js, "q('#sync-review h2')?.textContent==='Copy and switch storage?'")
    js("q('#sync-review .primary').click()")
    wait(js, "JSON.parse(m.database.syncState).folder==="+json.dumps(path)+" && "+ready)


with tempfile.TemporaryDirectory(dir=demo.ROOT) as tmp:
    profile = Path(tmp) / "profile"
    with browser(profile) as js:
        settings(js)
        try:
            if mode == "publish":
                folder = Path(tmp) / "source"
                folder.mkdir()
                run(js, "await m.files.add([new window.File(['cloud-fixture'],'test.txt')]);")
                assert run(js, "return await m.folderSync.connect("+json.dumps(str(folder))+
                           ",'fixture phrase only',true,()=>true,true)")
                migrate(js, url+"-source", "Copy to Kivo Cloud")
                assert (folder/"kivo-sync-31.vault").is_file()
                migrate(js, url, "Copy to another server")
                print("PASS folder to cloud and cloud to cloud with original retained")
            else:
                js("[...document.querySelectorAll('.sync-wizard button')].find(b=>b.textContent.includes('Self-hosted Kivo Cloud')).click()")
                enroll(js, url)
                wait(js, "q('.sync-wizard').textContent.includes('Use passphrase')")
                button(js, "Use passphrase")
                wait(js, "q('#sync-password[open]')")
                js("""q('#sync-password input').value='fixture phrase only';
                      q('#sync-password input[type=checkbox]').checked=true;
                      q('#sync-password form').requestSubmit()""")
                wait(js, "q('#sync-review h2')?.textContent==='Review Kivo Sync'")
                js("q('#sync-review .primary').click()")
                wait(js, ready)
            assert run(js, "return await m.folderSync.sync()")
        except Exception:
            print(js("return [m.folderSync.status,q('#sync-review h2')?.textContent, q('.sync-box p')?.textContent]"))
            raise
    with browser(profile) as js:
        settings(js)
        wait(js, ready)
        assert run(js, """const a=m.files.unique(JSON.parse(m.database.data))[0];
          return new TextDecoder().decode(await m.files.read(a))==='cloud-fixture'""")
        button(js, "Disconnect storage")
        wait(js, "q('#sync-review .primary')")
        js("q('#sync-review .primary').click()")
        wait(js, "q('.sync-state').textContent==='Not connected'")
        print("PASS restart, decrypt attachment, disconnect")
