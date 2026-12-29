"""Exercise restart against a disposable staged launcher and synthetic local queue."""
import sys,os,json,tempfile,socket,time,subprocess,hashlib
from pathlib import Path
sys.path.insert(0,os.getcwd())
from first_launch_test import select_runtime
from storage_test import demo,browser,wait
stage=Path(sys.argv[1]).resolve()
if stage.parent!=(demo.ROOT/'dist').resolve() or not stage.name.startswith('Kivo-'):
    raise ValueError('Pass a disposable build stage in dist, never an installed browser')
select_runtime(stage)
os.environ['MOZ_HEADLESS']='1'
demo.SITES=[]
demo.PREFS+='user_pref("cardbrowser.firstFlight.v1",true);\nuser_pref("cardbrowser.update.test",true);\n'
with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    root=Path(tmp)
    folder=root/'Kivo/Updates/machine-local'
    folder.mkdir(parents=True)
    fields=(stage/'update.conf').read_text().split('|')
    assert fields[:3]==['KIVO1','machine','local']
    fields[3]=str(int(fields[3])+1)
    (root/'update.conf').write_text('|'.join(fields))
    asset=folder/(hashlib.sha256(b'test').hexdigest().upper()+'.exe')
    asset.write_bytes(b'test')
    subprocess.run(['pwsh','-NoProfile','-File','packaging/update.ps1','-Stage',str(root),'-Machine','-Installer',str(asset)],check=True,creationflags=subprocess.CREATE_NO_WINDOW)
    asset.with_suffix('.exe.manifest').rename(folder/'pending')
    profile=root/'profile'
    port=profile/'MarionetteActivePort'
    clicked=False
    try:
        with browser(profile) as js:
            initial=int(port.read_text())
            js("""const f=Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
                f.initWithPath("""+json.dumps(tmp)+""");Services.dirsvc.undefine("LocalAppData");
                Services.dirsvc.set("LocalAppData",f)""")
            wait(js,"document.querySelector('.kl-update')")
            assert js("""for(let i=0;i<10;i++){
                m.refreshSidebar();
                const rows=document.querySelectorAll('.kl-update');
                if(rows.length!==1||getComputedStyle(rows[0]).animationName!=='none')return false;
            }return true""")
            print("PASS update notice stays steady through repeated redraws")
            js("window.openAboutDialog()")
            wait(js,"document.querySelector('#kivo-about .ka-action')?.textContent==='Restart now'")
            js("document.querySelector('#kivo-about').close()")
            print("PASS About recognizes the verified staged update")
            print("Restarting from sidebar")
            js("window.setTimeout(()=>document.querySelector('.kl-update .kl-row button').click(),50)")
            clicked=True
            time.sleep(2)
    except (EOFError,ConnectionError,OSError):
        if not clicked: raise
    for _ in range(150):
        if port.exists() and port.stat().st_size and int(port.read_text())!=initial:break
        time.sleep(.1)
    assert port.exists() and int(port.read_text())!=initial
    with socket.create_connection(('127.0.0.1',int(port.read_text())),10) as sock:
        stream=sock.makefile('rb')
        def recv():
            n=b''
            while (b:=stream.read(1))!=b':':
                if not b:raise EOFError
                n+=b
            return json.loads(stream.read(int(n)))
        recv()
        for i,(name,params) in enumerate([('WebDriver:NewSession',{'capabilities':{'alwaysMatch':{}}}),('Marionette:Quit',{'flags':['eForceQuit']})]):
            b=json.dumps([0,i,name,params]).encode()
            sock.sendall(str(len(b)).encode()+b':'+b)
            reply=recv()
            assert not reply[2],reply[2]
    time.sleep(2)
    print('PASS restart reopened same disposable profile and accepted a new session')
