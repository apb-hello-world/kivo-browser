"""Build a local Apple Silicon preview from a verified ARM.app in the parent folder."""
from pathlib import Path
import json, plistlib, subprocess, zipfile, re, shutil, os
run=subprocess.check_call
import argparse, mac_sign
from check_gecko_inputs import verify_mac_app
parser=argparse.ArgumentParser()
parser.add_argument("--developer-id",action="store_true")
args=parser.parse_args()
signer=mac_sign.identity() if args.developer_id else None
app=Path('Kivo.app')
if app.exists(): raise FileExistsError(app)
source = Path('../ARM.app')
verify_mac_app(source)
run(['ditto',source,app])
verify_mac_app(app)
c=app/'Contents'
r=c/'Resources'
info=c/'Info.plist'
p=plistlib.loads(info.read_bytes())
p.update(CFBundleName='Kivo',CFBundleDisplayName='Kivo',CFBundleIdentifier='day.aterrible.kivo.preview',
         CFBundleExecutable='Kivo',CFBundleShortVersionString='54.0.3',CFBundleIconFile='kivo.icns')
p.pop('CFBundleIconName',None)
from datetime import datetime, timezone
build=datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')
if Path("update.conf").exists():
    config=Path("update.conf").read_text()
    if not signer or not re.fullmatch(r"KIVO1\|macos-arm64\|(preview|beta|github)\|[0-9]{14}\|[A-F0-9]{144}",config):
        raise ValueError("Invalid signed release configuration")
    build=config.split("|")[3]
    (r/"update.conf").write_text(config)
p['CFBundleVersion']=build
info.write_bytes(plistlib.dumps(p))
(r/'kivo-build').write_text(build)
for localized in r.glob('*.lproj/InfoPlist.strings'):
    run(['plutil','-convert','binary1',localized])
    run(['plutil','-replace','CFBundleName','-string','Kivo',localized])
icons=Path('kivo.iconset')
icons.mkdir()
for size in (16,32,128,256,512):
    for factor in (1,2):
        n=str(size*factor)
        out=icons/('icon_%dx%d%s.png'%(size,size,'@2x' if factor==2 else ''))
        run(['sips','-z',n,n,'kivo-1024.png','--out',out],stdout=subprocess.DEVNULL)
run(['iconutil','-c','icns',icons,'-o',r/'kivo.icns'])
ini=(r/'application.ini').read_text().split('[Crash Reporter]')[0]
ini=ini[ini.index('[App]'):].replace('Vendor=Mozilla','Vendor=Kivo').replace('Name=Firefox\n','Name=Kivo\nProfile=Kivo\nUAName=Firefox\n')
ini=re.sub('(?m)^RemotingName=.*','RemotingName=kivo',ini)
ini=re.sub('(?m)^CodeName=.*','CodeName=Kivo',ini).replace('EnableProfileMigrator=1','EnableProfileMigrator=0')
ini=re.sub('(?m)^BuildID=.*','BuildID='+build,ini)
for d in (r,r/'browser'): (d/'application.ini').write_text(ini)
(r/'distribution').mkdir(exist_ok=True)
(r/'distribution/policies.json').write_text('{"policies":{"DisableAppUpdate":true}}')
hooks=json.loads(Path('hooks.json').read_text())
def inject(data,key):
    s=data.decode().replace('\r\n','\n')
    for before,after,addition in hooks.pop(key):
        a,b=before.splitlines(True),after.splitlines(True)
        for n in range(4,0,-1):
            right=''.join(b[:n])
            left=''.join(a[-n:])
            if right.strip() and s.count(right)==1:
                pos=s.index(right)
                break
            if left.strip() and s.count(left)==1:
                pos=s.index(left)+len(left)
                break
        else: raise ValueError((key,before,after))
        s=s[:pos]+addition+s[pos:]
    return s.encode()
for base in (r,r/'browser'):
    jar=base/'omni.ja'
    with zipfile.ZipFile(jar) as src,zipfile.ZipFile(base/'new.ja','x',zipfile.ZIP_DEFLATED) as dst:
        for name in src.namelist():
            if name.startswith('jsloader/') or name.startswith('jssubloader/'): continue
            data=src.read(name)
            key=Path(name).name
            if key in hooks: data=inject(data,key)
            if name.endswith('/firefox-branding.js'): data+=Path('prefs.js').read_bytes()
            if name.endswith(('/branding/brand.ftl','/branding/brand.properties')):
                data=re.sub(rb'Firefox Nightly|Nightly|Firefox',b'Kivo',data)
            if name.endswith('/branding/about-logo.svg'): data=Path('assets/kivo.svg').read_bytes()
            if name.endswith(('/branding/about-logo.png','/branding/about-logo@2x.png')): data=Path('kivo-256.png').read_bytes()
            dst.writestr(name,data)
        if base!=r:
            for f in Path('assets').iterdir():dst.write(f,'chrome/browser/content/browser/'+f.name)
    os.replace(base/'new.ja',jar)
if hooks: raise ValueError(list(hooks))
flags=['-DKIVO_TEAM="'+signer[1]+'"'] if signer else []
run(['clang','-arch','arm64',*flags,'-fobjc-arc','-framework','Foundation','mac_launcher.m','-o',c/'MacOS/Kivo'])
if signer:
    mac_sign.sign(app,signer)
else:
    run(['codesign','--force','--deep','--sign','-',app])
run(['codesign','--verify','--deep','--strict',app])
run(['file',c/'MacOS/Kivo',c/'MacOS/firefox'])
