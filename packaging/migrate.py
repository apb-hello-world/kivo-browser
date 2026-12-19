"""Import one closed development profile into the local Kivo preview."""
import configparser, ctypes, hashlib, io, json, os, re, shutil, sys, uuid
from pathlib import Path

source=Path(__file__).resolve().parents[1]/'flows-profile'
root=Path(os.environ['APPDATA'])/'Kivo'
runtime=Path(os.environ['LOCALAPPDATA'])/'Programs/Kivo/runtime'
files=['profiles.ini','installs.ini']

def read_ini(path):
    ini=configparser.RawConfigParser()
    ini.optionxform=str
    ini.read_string(path.read_text(encoding='utf-8-sig'))
    return ini

def ensure_closed(folder):
    lock=folder/'parent.lock'
    if not lock.exists(): return
    dll=ctypes.WinDLL('kernel32',use_last_error=True)
    dll.CreateFileW.restype=ctypes.c_void_p
    handle=dll.CreateFileW(str(lock),0x80000000,0,None,3,0,None)
    if handle==ctypes.c_void_p(-1).value:
        raise SystemExit(f'Close the browser using {folder} before continuing.')
    dll.CloseHandle(ctypes.c_void_p(handle))

def check_closed():
    ensure_closed(source)
    for folder in (root/'Profiles').iterdir():
        ensure_closed(folder)

def update_index(old,new):
    for name in files:
        if (root/name).read_bytes()!=old[name]:
            raise SystemExit('Kivo changed profiles during import. Close it and try again.')
    changed=[]
    try:
        for name in files:
            tmp=root/(name+'.'+uuid.uuid4().hex+'.tmp')
            tmp.write_bytes(new[name])
            tmp.replace(root/name)
            changed.append(name)
    except BaseException:
        for name in changed:
            (root/name).write_bytes(old[name])
        raise

def digest(path):
    return hashlib.sha256(path.read_bytes()).digest()

def copy_file(src,dst):
    if src.is_symlink() or src.is_junction(): raise ValueError('Unexpected profile link')
    shutil.copyfile(src,dst)
    if digest(src)!=digest(dst): raise OSError('Copy verification failed')
    return dst

def copy_dir(src,dst):
    if src.is_symlink() or src.is_junction(): raise ValueError('Unexpected directory link')
    dst.mkdir(parents=True,exist_ok=True)
    for child in src.iterdir():
        target=dst/child.name
        if child.is_dir(): copy_dir(child,target)
        else: copy_file(child,target)

def import_data(dest):
    # SessionStore holds tab order, metadata, closed items and window state.
    for name in ('sessionstore.jsonlz4','containers.json','extension-settings.json','search.json.mozlz4',
                 'xulstore.json','handlers.json','permissions.sqlite','content-prefs.sqlite',
                 'storage-sync-v2.sqlite','tabnotes.sqlite','favicons.sqlite','places.sqlite'):
        if not (source/name).exists(): continue
        for suffix in (['','-wal','-journal'] if name.endswith('.sqlite') else ['']):
            if (source/(name+suffix)).is_file(): copy_file(source/(name+suffix),dest/(name+suffix))
    for name in ('extensions','extension-store','extension-store-menus','extension-store-permissions',
                 'browser-extension-data','sessionstore-backups'):
        if (source/name).exists(): copy_dir(source/name,dest/name)
    for directory in (source/'storage/default').glob('moz-extension*'):
        copy_dir(directory,dest/'storage/default'/directory.name)
    # Preserve UUID mappings, preferences and extension state. Leave developer
    # automation, profile-group references and account identity behind.
    lines=[]
    for line in (source/'prefs.js').read_text(encoding='utf8').splitlines():
        match=re.match(r'user_pref\("([^"]+)"',line)
        if not match: continue
        key=match[1]
        if key.startswith(('marionette.','remote.','services.sync.','identity.fxaccounts.',
                           'toolkit.profiles.','browser.profiles.','datareporting.','app.update.',
                           'browser.startup.last','browser.sessionstore.upgradeBackup',
                           'browser.privateWindowSeparation.','browser.firefoxbridge.',
                           'extensions.lastApp','extensions.lastPlatform','extensions.databaseSchema',
                           'toolkit.startup.','browser.shell.')): continue
        if key in ('cardbrowser.seedDemo','browser.startup.page','browser.sessionstore.resume_session_once'): continue
        lines.append(line)
    lines+=['user_pref("browser.startup.page", 3);','user_pref("cardbrowser.seedDemo", false);']
    (dest/'prefs.js').write_text('\n'.join(lines)+'\n',encoding='utf8')
    db=json.loads((source/'extensions.json').read_text(encoding='utf8'))
    db['addons']=[addon for addon in db['addons'] if addon['location']=='app-profile']
    for addon in db['addons']:
        xpi=dest/'extensions'/Path(addon['path']).name
        if not xpi.is_file(): raise ValueError('Missing extension archive')
        addon['path']=str(xpi)
        addon['rootURI']='jar:'+xpi.as_uri()+'!/'
    (dest/'extensions.json').write_text(json.dumps(db),encoding='utf8')
    print(f"Verified session and {len(db['addons'])} extension archives.")

def main():
    if not (runtime/'Kivo.exe').exists(): raise SystemExit('Install Kivo first.')
    check_closed()
    old={name:(root/name).read_bytes() for name in files}
    backup=root/'DevelopmentImport'
    if sys.argv[1:]==['--rollback']:
        if any(old[n]!=(backup/('after-'+n)).read_bytes() for n in files):
            raise SystemExit('The profile index changed. Use about:profiles to switch safely.')
        update_index(old,{n:(backup/n).read_bytes() for n in files})
        print('Previous profile selection restored. Imported profile files retained.')
        return
    if sys.argv[1:]: raise SystemExit('Usage: migrate.py [--rollback]')
    if backup.exists(): raise SystemExit('Import already prepared. No profiles changed.')
    profiles,installs=[read_ini(root/n) for n in files]
    if len(installs.sections())!=1: raise SystemExit('Expected one registered Kivo installation.')
    ident=installs.sections()[0]
    section='Install'+ident
    current=installs[ident]['Default']
    if profiles[section]['Default']!=current: raise SystemExit('Mismatched profile indexes.')
    if Path(read_ini(root/current/'compatibility.ini')['Compatibility']['LastPlatformDir'])!=runtime:
        raise SystemExit('Unexpected installation path.')
    session=source/'sessionstore.jsonlz4'
    if not session.exists() or session.read_bytes()[:8]!=b'mozLz40\0':
        raise SystemExit('No clean session. Close the development build normally first.')
    stamp=digest(session)
    rel='Profiles/'+uuid.uuid4().hex[:12]+'.development'
    dest=root/rel
    dest.mkdir()
    import_data(dest)
    check_closed()
    if digest(session)!=stamp: raise SystemExit('Source changed during import.')
    idx=next(i for i in range(10000) if f'Profile{i}' not in profiles)
    profiles[f'Profile{idx}']={'Name':'Kivo Development Import','Path':rel,'IsRelative':'1'}
    profiles[section]['Default']=rel
    installs[ident]['Default']=rel
    new={}
    backup.mkdir()
    for name,ini in zip(files,(profiles,installs)):
        buf=io.StringIO()
        ini.write(buf,space_around_delimiters=False)
        new[name]=buf.getvalue().encode()
        (backup/name).write_bytes(old[name])
        (backup/('after-'+name)).write_bytes(new[name])
    update_index(old,new)
    print('Selected',dest)
    print('Previous profile retained:',current)
if __name__=='__main__': main()
