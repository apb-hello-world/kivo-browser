"""Preview 43 browser UI regression. Never use a real profile or sync folder."""
from pathlib import Path
import tempfile, json, os, base64
from storage_test import browser, demo, run, wait

if os.getenv("KIVO_TEST_STAGE"):
    demo.EXE = Path(os.environ["KIVO_TEST_STAGE"]) / "runtime/Kivo.exe"
    os.environ["XUL_APP_FILE"] = str(demo.EXE.parent / "browser/application.ini")
demo.PREFS+='user_pref("cardbrowser.firstFlight.v1", true);\n'
demo.SITES=["https://example.invalid/test"]
phrase="preview old test phrase"
new="preview replacement phrase"
ready="q('.sync-state').textContent==='In sync'"

def capture(js,name):
    if os.getenv("KIVO_SHOTS"):
        (demo.ROOT/"dist"/("preview431-"+name+".png")).write_bytes(base64.b64decode(
            js.call("WebDriver:TakeScreenshot",full=False)["value"]))

def submit(js, text):
    wait(js,"q('#sync-password[open]')")
    js("for(const field of document.querySelectorAll('#sync-password input:not([type=checkbox])'))field.value="+json.dumps(text)+";q('#sync-password form').requestSubmit()")

def click(js, selector):
    wait(js,"q("+json.dumps(selector)+")?.disabled===false")
    js("q("+json.dumps(selector)+").click()")

def verify(js):
    wait(js,"q('#sync-review .sync-code')")
    code=js("window.recoveryPanel=q('#sync-review:modal');return q('.sync-code').textContent")
    click(js,"#sync-review .primary")
    submit(js,code)
    wait(js,"q('#sync-review h2')?.textContent==='Recovery key verified'")
    assert js("return window.recoveryPanel===q('#sync-review:modal')")
    click(js,"#sync-review .primary")
    wait(js,ready)
    return code

def button(js,label):
    js("[...document.querySelectorAll('#settings-sync button')].find(b=>b.textContent.startsWith("+json.dumps(label)+")).click()")

def exercise(a,b):
    for js in (a,b):
        js("window.q=s=>document.querySelector(s);q('#card-settings').click();q('[aria-controls=settings-sync]').click()")
        assert js("return q('.sync-wizard').dataset.storage==='choose'")
        button(js,"Shared folder")
        assert js("return q('.sync-wizard').offsetHeight>0 && document.querySelectorAll('.sync-wizard button:not(.sync-back)').length===2")
        assert js("return new Set([...document.querySelectorAll('.sync-wizard button:not(.sync-back)')].map(b=>getComputedStyle(b).backgroundColor)).size===1")
        capture(js,"setup")
        click(js,".sync-wizard button:nth-child(2)")
        assert js("return q('.sync-wizard').textContent.includes('Use passphrase')")
        click(js,".sync-back")
    run(a,"await m.files.add([new window.File(['private-attachment'],'test.txt')]);")
    def connect(js,pw,create=False):
        return run(js,"return await m.folderSync.connect("+json.dumps(str(folder))+","+json.dumps(pw)+","+json.dumps(create)+",()=>true)")
    assert connect(a,phrase,True)
    assert connect(b,phrase)
    assert run(a,"return await m.folderSync.sync()")
    click(a,".sync-recovery")
    submit(a,phrase)
    old=verify(a)
    header=folder/"kivo-sync-31.vault"
    original=header.read_bytes()
    click(a,".sync-revoke")
    click(a,"#sync-review .primary")
    submit(a,new)
    key=verify(a)
    assert key!=old and header.read_bytes().startswith(b"KIVOS43")
    assert a("return m.folderSync.devices().length")==0
    assert not run(b,"return await m.folderSync.sync()")
    b("m.folderSync.pause()")
    assert not connect(b,phrase)
    button(b,"Recover with key")
    submit(b,old)
    wait(b,"m.folderSync.status.includes('Could not unlock')")
    print("PASS rotation, verification, retired profile, old passphrase and recovery key denied")
    button(b,"Pair with device")
    wait(b,"q('#sync-review .pair-short')")
    code=b("q('#sync-review input').checked=false;return q('.pair-short').textContent")
    assert len(code)==9 and b("return q('#sync-review .primary').disabled")
    assert run(a,"return await m.folderSync.sync()")
    wait(a,"q('#sync-request:popover-open .mc-primary')")
    click(a,"#sync-request .mc-primary")
    wait(a,"q('.pair-entry')")
    assert a("const i=q('.pair-entry');i.value='abcd';i.dispatchEvent(new InputEvent('input',{inputType:'insertText'}));return i.value")== "ABCD-"
    submit(a,"invalid")
    wait(a,"q('#sync-password [role=alert]').textContent.length")
    request=next(folder.glob("*.request"))
    duplicate=folder/(request.name[:8]+"f"*24+".request")
    duplicate.write_bytes(request.read_bytes())
    submit(a,code)
    wait(a,"q('#sync-password [role=alert]').textContent.includes('Multiple')")
    duplicate.unlink()
    submit(a,code)
    wait(a,"q('.pair-check')")
    assert a("return q('.pair-check').textContent")==b("return q('.pair-check').textContent")
    capture(a,"approve")
    capture(b,"pair")
    click(a,"#sync-review footer button:first-child")
    wait(a,ready)
    assert not list(folder.glob("*.answer"))
    click(a,".sync-approve")
    submit(a,code)
    click(a,"#sync-review .primary")
    submit(a,new)
    click(b,"#sync-review .primary")
    wait(b,ready)
    assert not list(folder.glob("*.request")) and not list(folder.glob("*.answer"))
    assert run(a,"return await m.folderSync.sync()")
    assert len(a("return m.folderSync.devices()"))==1
    print("PASS explicit re-pairing, temporary files removed")
    b("m.folderSync.pause()")
    button(b,"Recover with key")
    submit(b,key)
    wait(b,ready)
    assert run(b,"return await m.folderSync.sync()")
    for p in folder.rglob("*"):
        if p.is_file():
            assert all(x.encode() not in p.read_bytes() for x in [old,key,phrase,new,"private-attachment"])
    current=header.read_bytes()
    header.write_bytes(original)
    b("m.folderSync.pause()")
    assert not connect(b,phrase)
    header.write_bytes(current)
    assert connect(b,new)
    print("PASS recovery, encrypted attachments, older header refused")
    return key

with tempfile.TemporaryDirectory(dir=demo.ROOT) as tmp:
    root=Path(tmp)
    folder=root/"vault"
    folder.mkdir()
    with browser(root/"owner") as a,browser(root/"peer") as b:
        try:
            key=exercise(a,b)
            backups=root/"backups"
            backups.mkdir()
            a("Services.prefs.setStringPref('kivo.localSync.backups.'+JSON.parse(m.database.syncState).vault,JSON.stringify({keep:2,copies:[],enabled:true,folder:"+json.dumps(str(backups))+"}))")
            a("[...document.querySelectorAll('#settings-backups button')].find(b=>b.textContent.startsWith('Back up sync')).click()")
            wait(a,"!document.querySelector('#settings-backups button').disabled")
            backup=next(backups.glob("*.kivovault"))
        except Exception:
            for js in (a,b):
                print(js("return [m.folderSync.status,document.querySelector('#sync-review h2,#sync-password h2')?.textContent]"))
            raise
    with browser(root/"fresh") as js:
        js("window.q=s=>document.querySelector(s)")
        restored=run(js,"return await m.vaultBackups.restore("+json.dumps(str(backup))+","+json.dumps(key)+","+json.dumps(str(root))+")")
        assert next(Path(restored).glob("generation-*")).is_dir()
        js("window.done=null;m.folderSync.recover("+json.dumps(restored)+","+json.dumps(key)+").then(ok=>window.done=ok)")
        click(js,"#sync-review .primary")
        wait(js,"window.done!==null")
        assert js("return window.done"),js("return m.folderSync.status")
        assert run(js,"""const a=m.files.unique(JSON.parse(m.database.data))[0];
            return new TextDecoder().decode(await m.files.read(a))==='private-attachment'""")
        print("PASS fresh profile restored attachment from recovery key with original profiles closed")
