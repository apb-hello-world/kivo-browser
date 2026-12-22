"""Live Windows fixture. Pass a test server SSH target and trusted HTTPS origin."""
from pathlib import Path
import json
import secrets
import subprocess
import sys
import tempfile
from storage_test import browser, demo, run, wait

target, origin = sys.argv[1:]
name = "smoke-" + secrets.token_hex(6)
url = origin + "/v1/" + name
demo.SITES = ["https://example.invalid/"]
demo.PREFS += 'user_pref("cardbrowser.firstFlight.v1",true);\n'


def admin(command, device=""):
    return subprocess.check_output(["ssh", "-T", "-o", "BatchMode=yes", target,
        "cd kivo-cloud48 && docker compose -p kivo48 exec -T cloud python cloud.py "
        + command + " " + name + " " + device], text=True).strip()


def click(js, selector="#sync-review .primary"):
    query = "q("+json.dumps(selector)+")"
    wait(js, query+"?.disabled===false")
    js(query+".click()")


def fill(js, selector, value):
    wait(js, "q("+json.dumps(selector)+")")
    js.call("WebDriver:ExecuteScript", script="""
        const el=document.querySelector(arguments[0]);
        el.value=arguments[1];el.dispatchEvent(new Event('input',{bubbles:true}));
    """, args=[selector, value], newSandbox=True)


def button(js, label):
    js("[...document.querySelectorAll('#settings-sync button')].find(b=>b.textContent.startsWith("+json.dumps(label)+")).click()")


def exercise(a, b, folder):
    for js in (a,b):
        js("window.q=s=>document.querySelector(s);q('#sync-indicator').click()")
    assert run(a,"return await m.folderSync.connect("+json.dumps(str(folder))+",'private test fixture',true,()=>true,true)")
    button(a, "Copy to Kivo Cloud")
    fill(a, "#sync-review input[type=url]", url)
    fill(a, "#sync-review input[type=password]", admin("invite","desktop"))
    click(a)
    wait(a, "q('#sync-review h2')?.textContent==='Copy and switch storage?'")
    click(a)
    wait(a, "JSON.parse(m.database.syncState).folder==="+json.dumps(url)+" && q('.sync-state').textContent==='In sync'")
    archive=folder.parent/"archives"
    archive.mkdir()
    a("Services.prefs.setStringPref('kivo.localSync.backups.'+JSON.parse(m.database.syncState).vault,JSON.stringify({keep:2,copies:[],enabled:true,folder:"+json.dumps(str(archive))+"}))")
    a("[...document.querySelectorAll('#settings-backups button')].find(b=>b.textContent.startsWith('Back up sync')).click()")
    wait(a,"!document.querySelector('#settings-backups button').disabled")
    backup=next(archive.glob("*.kivovault"))
    restored=run(a,"return await m.vaultBackups.restore("+json.dumps(str(backup))+",'private test fixture',"+json.dumps(str(archive))+")")
    assert (Path(restored)/"kivo-sync-31.vault").read_bytes()==(folder/"kivo-sync-31.vault").read_bytes()
    print("PASS Cloud vault backup and independent recovery")
    admin("grant","desktop")
    button(a,"Cloud devices")
    wait(a,"q('.cloud-access .primary')")
    assert a("const d=window.panel=q('.cloud-access');return d.scrollWidth===d.clientWidth")
    click(a,".cloud-access .primary")
    wait(a,"q('#sync-review h2')?.textContent==='Add a device'")
    assert a("return window.panel===q('#sync-review:modal') && panel.scrollWidth===panel.clientWidth")
    fill(a,"#sync-review input","Travel laptop")
    click(a)
    wait(a,"q('.cloud-invite img')?.naturalWidth>0")
    invite = a("return q('.cloud-invite input').value")
    assert invite.startswith("KIVO48 "+url+"#")
    click(a)
    button(b,"Enter invitation")
    fill(b,"#sync-review input",invite)
    click(b)
    wait(b,"q('#sync-review strong')?.textContent==="+json.dumps(url))
    click(b)
    wait(b,"q('.pair-short')")
    code=b("q('#sync-review input').checked=false;return q('.pair-short').textContent")
    print("PASS manager grant, private QR, invitation import and automatic pairing request")
    assert run(a,"return await m.folderSync.sync()")
    click(a,"#sync-request .mc-primary")
    fill(a,".pair-entry",code)
    a("q('#sync-password form').requestSubmit()")
    wait(a,"q('.pair-check')")
    assert a("return q('.pair-check').textContent")==b("return q('.pair-check').textContent")
    click(a)
    click(b)
    wait(b,"q('#sync-review h2')?.textContent==='Review Kivo Sync'")
    click(b)
    wait(b,"q('.sync-state').textContent==='In sync'")
    button(b,"Cloud devices")
    wait(b,"q('.cloud-access')")
    assert b("return !q('.cloud-access .primary')")
    click(b,".cloud-access footer button")
    button(a,"Cloud devices")
    click(a,".cloud-list button")
    click(a)
    wait(a,"q('.cloud-list')?.children.length===1")
    click(a,".cloud-access footer button")
    assert not run(b,"return await m.folderSync.sync()")
    assert b("return m.folderSync.status.includes('Device access required')")
    print("PASS approval, merge, ordinary device restrictions and revocation")
    for js in (a,b):
        button(js,"Disconnect storage")
        click(js)


with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp:
    root=Path(tmp)
    folder=root/"vault"
    folder.mkdir()
    admin("create")
    try:
        with browser(root/"a") as a,browser(root/"b") as b:
            try:
                exercise(a,b,folder)
            except Exception:
                for js in (a,b):
                    print(js("return [m.folderSync.status,document.querySelector('#sync-review h2,#sync-password h2')?.textContent]"))
                raise
    finally:
        for line in admin("devices").splitlines():
            device=line.split()[0]
            if device in ("desktop","travel-laptop"):
                admin("revoke",device)
