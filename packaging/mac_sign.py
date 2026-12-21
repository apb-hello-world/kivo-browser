"""Local Apple Silicon signing. Select a single Developer ID without exporting a key."""
from pathlib import Path
from subprocess import check_call, check_output, STDOUT
import plistlib
import re

IDENTIFIER = "day.aterrible.kivo.preview"

def identity():
    listing = check_output(["security","find-identity","-v","-p","codesigning"],text=True)
    choices = re.findall(r'([0-9A-Fa-f]{40}) "Developer ID Application: .*? \(([A-Z0-9]{10})\)"',listing)
    if len(choices)!=1:
        raise RuntimeError(f"Expected one valid Developer ID Application identity, found {len(choices)}")
    return choices[0]

def requirement(team):
    return (f'identifier "{IDENTIFIER}" and anchor apple generic and '
            f'certificate leaf[subject.OU] = "{team}" and '
            'certificate leaf[field.1.2.840.113635.100.6.1.13] exists')

def signed_team(app):
    details=check_output(["codesign","-dv",app],stderr=STDOUT,text=True)
    match=re.search(r'^TeamIdentifier=([A-Z0-9]{10})$',details,re.M)
    if match:return match[1]
    if "Signature=adhoc" in details:return None
    raise ValueError("Unrecognized signing identity")

def verify(app,team):
    for target in (app,app/"Contents/MacOS/firefox"):
        check_call(["codesign","--verify","--strict","--deep","-R="+requirement(team),target])

def sign(app,signer):
    # Match Gecko's production JIT needs without Mozilla-only credentials.
    entitlements={
        "firefox":["cs.allow-jit","device.audio-input","device.camera","personal-information.location","smartcard"],
        "plugin-container.app":["cs.allow-jit"],
        "security-module-helper.app":["smartcard","cs.disable-library-validation"],
        "media-plugin-helper.app":["cs.disable-library-validation"],
    }
    nested=[]
    binaries=[]
    mains=set()
    for path in app.rglob("*"):
        if path.is_symlink():continue
        if path.suffix in (".app",".framework") and path.is_dir():
            nested.append(path)
            contents=path/"Contents" if path.suffix==".app" else path/"Resources"
            name=plistlib.loads((contents/"Info.plist").read_bytes())["CFBundleExecutable"]
            mains.add((contents/"MacOS"/name if path.suffix==".app" else path/name).resolve())
        elif path.is_file():
            with path.open("rb") as f:
                if f.read(4) in (b"\xcf\xfa\xed\xfe",b"\xca\xfe\xba\xbe",b"\xca\xfe\xba\xbf"):
                    binaries.append(path)
    mains.add((app/"Contents/MacOS/Kivo").resolve())
    targets=[p for p in binaries if p.resolve() not in mains]
    targets+=sorted(nested,key=lambda p:len(p.parts),reverse=True)+[app]
    for path in targets:
        args=["codesign","--force","--options","runtime","--sign",signer[0]]
        args.append("--timestamp")
        if path.name=="firefox":args+=["--identifier",IDENTIFIER]
        if path.name in entitlements:
            plist=Path(path.name+".entitlements")
            plist.write_bytes(plistlib.dumps({"com.apple.security."+k:True for k in entitlements[path.name]}))
            args+=["--entitlements",plist]
        check_call([*args,path])
    verify(app,signer[1])
    for path in binaries:
        meta=check_output(["codesign","-dvvv",path],stderr=STDOUT,text=True)
        if not all(x in meta for x in ("TeamIdentifier="+signer[1],"Timestamp=","runtime","Authority=Developer ID Application:")):
            raise ValueError("Incomplete signature on "+str(path))
    print("Verified signing inventory:",len(binaries),"Mach-O files")
