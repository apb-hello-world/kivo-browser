"""Collect reviewed Kivo assets and insertion-only Gecko hooks on Windows."""
from pathlib import Path
import subprocess, json, re, zipfile, ast
root=Path(__file__).resolve().parents[1]
def git(*args):
    return subprocess.check_output(['git','-C',root/'firefox',*args]).decode().replace('\r\n','\n')
rev='d1465cfe71183d702a80ed5c2897b87b83e9f5ba'
if git('rev-parse','HEAD').strip()!=rev: raise ValueError('Check Gecko revision')
# Keep the same flat asset names used by build.ps1 and Gecko.
sources={'kivo-star.svg':'branding/star.svg','kivo-mark.svg':'branding/kivo.svg','kivo.svg':'branding/kivo.svg'}
for source in (root/'src').glob('*/*'):
    if not source.is_file(): continue
    if source.name in sources: raise ValueError('Duplicate browser asset: '+source.name)
    sources[source.name]=source.relative_to(root).as_posix()
hooks={}
with zipfile.ZipFile(root/'dist/kivo-mac.zip','w',zipfile.ZIP_DEFLATED) as z:
    for name in git('diff','HEAD','--name-only','browser').splitlines():
        if name=='browser/base/jar.mn':
            for f in re.findall(r'^\+\s+content/browser/([\w.-]+) ',git('diff','HEAD','--',name),re.M):
                path=sources[f]
                subprocess.check_call(['git','ls-files','--error-unmatch',path],cwd=root,stdout=subprocess.DEVNULL)
                z.write(root/path,'assets/'+f)
            continue
        original=git('show','HEAD:'+name).splitlines(True)
        changes=[]
        for part in re.split(r'^@@ ',git('diff','-U0','HEAD','--',name),flags=re.M)[1:]:
            header,*lines=part.splitlines(True)
            at=int(re.match(r'-(\d+),0 ',header)[1])
            if any(not l.startswith('+') for l in lines): raise ValueError(name)
            changes.append([''.join(original[at-4:at]),''.join(original[at:at+4]),''.join(l[1:] for l in lines)])
        hooks[Path(name).name]=changes
    z.writestr('hooks.json',json.dumps(hooks))
    tree=ast.parse((root/'packaging/stage.py').read_text())
    prefs=next(ast.literal_eval(n) for n in ast.walk(tree) if isinstance(n,ast.Dict) and any(getattr(k,'value',None)=='cardbrowser.flyMode' for k in n.keys))
    z.writestr('prefs.js',''.join('\npref('+json.dumps(k)+', '+json.dumps(v)+');' for k,v in prefs.items())+'\n')
    for f in ['branding/kivo-1024.png','branding/kivo-256.png','packaging/mac_build.py','packaging/mac_launcher.m','packaging/mac_stage.py','packaging/mac_sign.py','packaging/mac_notary.py','packaging/mac_update_test.py','canvas_paste_test.py','canvas_item_test.py','canvas_selection_test.py','canvas_navigation_test.py','float_workspace_test.py','float_handoff_test.py','sidebar_activity_test.py','sync_trust_test.py','sync_cloud_test.py','vault_backup_test.py','sync_access_test.py','sync_rejoin_test.py','demo.py','storage_test.py']:
        z.write(root/f if '/' in f else root/'tests'/f,Path(f).name)
    print(len(z.namelist()),'members',len(hooks),'hooks',list(hooks))
