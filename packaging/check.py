"""Desktop-only smoke test. Use a disposable staging tree, never a live profile."""
import os, json, socket, subprocess, time, uuid
from pathlib import Path
stage=Path(Path('dist/stage.txt').read_text()).resolve()
assert stage.parent == Path('dist').resolve() and stage.name.startswith('Kivo-')
exe=stage/'Kivo.exe'
ini=stage/'runtime/browser/application.ini'
orig=ini.read_bytes()
name='KivoTest'+uuid.uuid4().hex[:10]
profile=Path(os.environ['APPDATA'])/name
def test():
    page=stage/'test page.html'
    page.write_text('<title>First link</title>')
    env=dict(os.environ,MOZ_REMOTE_ALLOW_SYSTEM_ACCESS='1',MOZ_MARIONETTE='1',MOZ_MARIONETTE_PREF_STATE='{"marionette.port":0}')
    def launch(*args): subprocess.run([exe,*args],check=True,env=env)
    launch('--open',page)
    for _ in range(160):
        port=next(profile.rglob('MarionetteActivePort'),None)
        if port and port.stat().st_size: break
        time.sleep(.1)
    print(profile,port,flush=True)
    if not port: raise RuntimeError("Kivo test browser did not start")
    sock=socket.create_connection(('127.0.0.1',int(port.read_text().strip())),10)
    f=sock.makefile('rb')
    def recv():
        size=b''
        while (b:=f.read(1))!=b':':
            if not b: raise EOFError
            size+=b
        return json.loads(f.read(int(size)))
    print(recv())
    def call(name,**params):
        payload=json.dumps([0,1,name,params]).encode()
        sock.sendall(str(len(payload)).encode()+b':'+payload)
        _,_,err,result=recv()
        if err: raise RuntimeError(err)
        return result
    call("WebDriver:NewSession",capabilities={"alwaysMatch":{}})
    call("Marionette:SetContext",value="chrome")
    def js(script):
        return call("WebDriver:ExecuteScript",script=script,args=[],newSandbox=True)["value"]
    info=js('return [Services.appinfo.name,Services.appinfo.remotingName,Services.dirsvc.get("ProfD",Ci.nsIFile).path,document.title,!!window.CardFlows,Services.prefs.getBoolPref("cardbrowser.flyMode",false)]')
    print(info,flush=True)
    assert name in info[2]
    try:
        print("Default status", js('return ChromeUtils.importESModule("moz-src:///browser/components/shell/ShellService.sys.mjs").ShellService.isDefaultBrowser(false, true)'))
        assert not js('return Services.prefs.getBoolPref("browser.privateWindowSeparation.enabled")')
        time.sleep(3)
        env.pop("MOZ_MARIONETTE")
        launch('--open','http://127.0.0.1:8899/test')
        time.sleep(4)
        urls=js('return Array.from(Services.wm.getEnumerator("navigator:browser")).flatMap(w=>w.gBrowser.tabs.map(t=>t.linkedBrowser.currentURI.spec))')
        print(urls)
        assert info[0]=='Kivo' and all(info[-2:]) and page.as_uri() in urls and 'http://127.0.0.1:8899/test' in urls
    finally:
        call('Marionette:Quit',flags=['eForceQuit'])
try:
    ini.write_bytes(orig.replace(b'Profile=Kivo',b'Profile='+name.encode()).replace(b'RemotingName=kivo',b'RemotingName='+name.lower().encode()))
    test()
finally:
    ini.write_bytes(orig)
    (stage/'test page.html').unlink(missing_ok=True)
