"""Read session counts via Gecko's JSONLZ4 decoder in a disposable blank profile."""
from pathlib import Path
import os, json, hashlib, subprocess, socket, time, sys, tempfile

exe=Path(os.environ['LOCALAPPDATA'])/'Programs/Kivo/Kivo.exe'
profile=Path(tempfile.mkdtemp(prefix="KivoInspector"))
(profile/'user.js').write_text('user_pref("marionette.port",0);\n')
subprocess.run([exe,'-headless','-no-remote','-profile',profile,'-marionette','-url','about:blank'],
               env=dict(os.environ,MOZ_REMOTE_ALLOW_SYSTEM_ACCESS='1'),check=True)
port=profile/'MarionetteActivePort'
for _ in range(200):
    if port.exists() and port.stat().st_size: break
    time.sleep(.1)
sock=socket.create_connection(('127.0.0.1',int(port.read_text().strip())),15)
f=sock.makefile('rb')
def receive():
    size=b''
    while (b:=f.read(1))!=b':':
        if not b: raise EOFError
        size+=b
    return json.loads(f.read(int(size)))
receive()
def call(name,**params):
    payload=json.dumps([0,1,name,params]).encode()
    sock.sendall(str(len(payload)).encode()+b':'+payload)
    _,_,err,result=receive()
    if err: raise RuntimeError(err)
    return result
call('WebDriver:NewSession',capabilities={'alwaysMatch':{}})
try:
    call('Marionette:SetContext',value='chrome')
    for arg in sys.argv[1:]:
        result=call('WebDriver:ExecuteAsyncScript',args=[str(Path(arg).resolve())],newSandbox=True,script="""
        const [file,done]=arguments;
        IOUtils.readJSON(file,{decompress:true}).then(data=>done(data.windows.map(w=>{
          const key='cardbrowser-flows-v1', spaces=JSON.parse(w.extData?.[key]||'[]');
          const count=k=>w.tabs.filter(t=>t.extData?.[k]).length;
          return {layout:[spaces.map(s=>[s.id,s.name,s.flows.map(f=>[f.id,f.name,f.context,f.accent])]),w.tabs.map(t=>Object.entries(t.extData||{}).filter(([k])=>k.startsWith('cardbrowser')).sort())],spaces:spaces.length,flows:spaces.flatMap(s=>s.flows).length,pages:w.tabs.length,
            placed:count(key),widths:count('cardbrowser-card-width'),pins:count('cardbrowser-essential'),
            grouped:count('cardbrowser-page-group'),history:Object.keys(w.extData||{}).filter(k=>k.includes('history')).length};
        }))).catch(e=>done(String(e)));
        """)['value']
        for window in result:
            window['layoutHash']=hashlib.sha256(json.dumps(window.pop('layout')).encode()).hexdigest()[:16]
        print(arg,result)
finally:
    call('Marionette:Quit',flags=['eForceQuit'])

