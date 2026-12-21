"""Stage the local Firefox artifact without changing the development runtime."""
from pathlib import Path
import shutil, tempfile, re, ctypes as c, struct, json, sys
from ctypes import wintypes as w

root=Path(__file__).resolve().parents[1]
dist=root/'dist'
source=root/'firefox/obj-fly/dist/bin'
stage=Path(tempfile.mkdtemp(prefix='Kivo-',dir=dist))
runtime=stage/'runtime'
browser=runtime/'browser'
launcher=stage/'Kivo.exe'
shutil.copyfile(dist/'build/Kivo.exe',launcher)
runtime.mkdir()
# Allowlist distribution directories. Do not include the dev profile, test
# servers, Mozilla's maintenance service, uninstall helper or Firefox updater.
dirs='actors browser chrome components contentaccessible defaults dictionaries fonts gmp-clearkey hyphenation localization modules moz-src res'.split()
files='chrome.manifest default.locale dependentlibs.list greprefs.js platform.ini nmhproxy.exe notification-helper.exe plugin-container.exe crashhelper.exe minidumpwriter.exe'.split()
for d in dirs:
    shutil.copytree(source/d,runtime/d,copy_function=shutil.copyfile)
for f in source.iterdir():
    if f.name in files or f.suffix.lower()=='.dll':
        shutil.copyfile(f,runtime/f.name)
exe=runtime/'Kivo.exe'
shutil.copyfile(source/'firefox.exe',exe)

if '--release' in sys.argv:
    if '--startup-probe' in sys.argv:
        raise ValueError('Local diagnostics cannot be released')
    # Validate the original Firefox executable before replacing its resources.
    import hashlib
    approved=json.loads((root/'packaging/signing-inputs.json').read_text())
    actual={p.relative_to(runtime).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in runtime.rglob('*') if p.suffix.lower() in ('.exe','.dll')}
    if actual != approved:
        changes=sorted(k for k in actual.keys() | approved.keys() if actual.get(k)!=approved.get(k))
        raise ValueError(f'Review changed Firefox signing inputs: {changes}')
shutil.copyfile(dist/'build/KivoMCP.exe',runtime/'KivoMCP.exe')

# Only update Windows branding resources on the unsigned development artifact.
k=c.WinDLL("kernel32",use_last_error=True)
def api(name,result,*args):
    fn=getattr(k,name)
    fn.argtypes=args
    fn.restype=result
    def checked(*values):
        ret=fn(*values)
        if not ret: raise c.WinError(c.get_last_error())
        return ret
    return checked
ptr=c.c_void_p
load=api('LoadLibraryExW',ptr,w.LPCWSTR,ptr,w.DWORD)
find=api('FindResourceW',ptr,ptr,ptr,ptr)
get=api('LoadResource',ptr,ptr,ptr)
lock=api('LockResource',ptr,ptr)
size=api('SizeofResource',w.DWORD,ptr,ptr)
begin=api('BeginUpdateResourceW',ptr,w.LPCWSTR,w.BOOL)
update=api('UpdateResourceW',w.BOOL,ptr,ptr,ptr,w.WORD,ptr,w.DWORD)
end=api('EndUpdateResourceW',w.BOOL,ptr,w.BOOL)
module=load(str(launcher),None,2)
ver=find(module,1,16)
version=c.string_at(lock(get(module,ver)),size(module,ver))
ico=(root/'branding/kivo.ico').read_bytes()
icons=struct.unpack_from('<H',ico,4)[0]
group=ico[:6]
session=begin(str(exe),False)
for i in range(icons):
    p=6+i*16
    length,offset=struct.unpack_from('<II',ico,p+8)
    group+=ico[p:p+12]+struct.pack('<H',500+i)
    update(session,3,500+i,1033,ico[offset:offset+length],length)
for resource in (1,32512):
    update(session,14,resource,1033,group,len(group))
update(session,16,1,1033,version,len(version))
end(session,False)

def edit(path,a,b):
    content=path.read_text(encoding='utf8')
    if a not in content: raise ValueError((path,a))
    path.write_text(content.replace(a,b),encoding='utf8')

# Firefox uses the -app file for profile roots, add-on compatibility and IPC.
ini=(source/'application.ini').read_text().split('[Crash Reporter]')[0]
ini=ini[ini.index('[App]'):].replace('Vendor=Mozilla','Vendor=Kivo').replace('Name=Firefox','Name=Kivo\nProfile=Kivo\nUAName=Firefox')
ini=re.sub(r'(?m)^RemotingName=.*','RemotingName=kivo',ini).replace('CodeName=Nightly','CodeName=Kivo')
ini=ini.replace('EnableProfileMigrator=1','EnableProfileMigrator=0')
(browser/'application.ini').write_text(ini,encoding='utf8')
(runtime/'application.ini').write_text(ini,encoding='utf8')
brand=browser/'localization/en-US/branding/brand.ftl'
edit(brand,'= Nightly','= Kivo')
edit(brand,'= Firefox','= Kivo')
edit(browser/'chrome/en-US/locale/branding/brand.properties','=Nightly','=Kivo')
art=browser/'chrome/browser/content/branding'
shutil.copyfile(root/'branding/kivo.svg',art/'about-logo.svg')
for name in ['about-wordmark.svg','firefox-wordmark.svg']:
    (art/name).write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 372 99"><text x="0" y="83" font-family="Segoe UI" font-weight="700" font-size="104" fill="#7af2db">Kivo</text></svg>')
for filename in ('about-logo.png','about-logo@2x.png','about-logo-private.png','about-logo-private@2x.png'):
    shutil.copyfile(root/'branding/kivo-256.png',art/filename)
for i in range(icons):
    p=6+i*16
    length,offset=struct.unpack_from('<II',ico,p+8)
    if ico[p] in [16,32,48,64,128]:
        (art/('icon%d.png'%ico[p])).write_bytes(ico[offset:offset+length])
if '--startup-probe' in sys.argv:
    from startup_probe import stage_probe
    stage_probe(runtime)
prefs=browser/'defaults/preferences/firefox-branding.js'
with prefs.open('a',encoding='utf8') as out:
    for name,value in {'cardbrowser.flyMode':True,'ui.key.menuAccessKeyFocuses':False,
        'browser.privateWindowSeparation.enabled':False,'browser.firefoxbridge.enabled':False,'browser.shell.checkDefaultBrowser':False,'browser.aboutwelcome.enabled':False,
        # Suppress Firefox's own first-run terms UI without recording acceptance.
        'browser.preonboarding.enabled':False,'termsofuse.bypassNotification':True,
        'browser.startup.homepage_override.mstone':'ignore','browser.startup.firstrunSkipsHomepage':True,
        'browser.startup.page':3,'browser.tabs.hoverPreview.showThumbnails':True,
        'browser.startup.preXulSkeletonUI':False,'browser.startup.blankWindow':False,
        'browser.newtabpage.activity-stream.asrouter.userprefs.cfr.features':False,
        'app.update.auto':False,'app.update.background.enabled':False,'app.update.url.manual':'about:blank',
        'app.update.url.details':'about:blank','browser.shell.defaultBrowserAgent.enabled':False,
        # Firefox's first-run data policy can open a background tab even
        # with health reports off. Disable submission, never fake consent.
        'datareporting.policy.dataSubmissionEnabled':False,
        'datareporting.healthreport.uploadEnabled':False}.items():
        print('\npref('+json.dumps(name)+', '+json.dumps(value)+');',file=out)
(runtime/'distribution').mkdir()
(runtime/'distribution/policies.json').write_text(json.dumps({'policies':{'DisableAppUpdate':True}}))
shell=runtime/'moz-src/browser/components/shell/ShellService.sys.mjs'
edit(shell,'    this._attemptedSetDefaultThisSession = true;\n\n    // On Windows,', '''    this._attemptedSetDefaultThisSession = true;
    if (Services.appinfo.name === "Kivo") {
      const app=Services.dirsvc.get("XREExeF",Ci.nsIFile).parent.parent;
      app.append("Kivo.exe");
      const process=Cc["@mozilla.org/process/util;1"].createInstance(Ci.nsIProcess);
      process.init(app);
      process.runw(false,["--default-settings"],1);
      return;
    }

    // On Windows,''')
edit(shell,'  isDefaultBrowser(startupCheck, forAllTypes) {',r'''  isDefaultBrowser(startupCheck, forAllTypes) {
    if (Services.appinfo.name === "Kivo") {
      if (startupCheck) this._checkedThisSession = true;
      return ["http", "https"].every(scheme => {
        const key = Cc["@mozilla.org/windows-registry-key;1"].createInstance(Ci.nsIWindowsRegKey);
        try {
          key.open(key.ROOT_KEY_CURRENT_USER,
            "Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\" + scheme + "\\UserChoice",
            key.ACCESS_READ);
          return key.readStringValue("ProgId") === "KivoURL";
        } catch {
          return false;
        } finally {
          key.close();
        }
      });
    }''')
# NSIS owns the Kivo shortcut. The upstream OS integration creates shortcuts
# to private_browsing.exe and registers helpers belonging to Firefox.
edit(shell.with_name('StartupOSIntegration.sys.mjs'),'  async onStartupIdle() {','''  async onStartupIdle() {
    if (Services.appinfo.name === "Kivo") return;''')
from omni import pack
pack(browser)
pack(runtime)
# Generate exact uninstall paths, leaving profiles and unrelated files alone.
with (stage.parent/(stage.name+'.nsh')).open('w',encoding='utf-8-sig') as manifest:
    for entry in sorted(stage.rglob('*'),key=lambda p:len(p.parts),reverse=True):
        op='RMDir' if entry.is_dir() else 'Delete'
        print(f'{op} "$INSTDIR\\{entry.relative_to(stage)}"',file=manifest)
(dist/'stage.txt').write_text(str(stage))
print(stage)




