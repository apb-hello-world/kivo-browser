"""Queue a locally built preview on the Mac. Never use for untrusted artifacts."""
from pathlib import Path
from subprocess import check_call, run, DEVNULL
import mac_sign
import fcntl
import os
import tempfile
import plistlib


def restore_registration(executable=None):
    """Keep a disposable native test bundle from taking incoming web links."""
    root=Path(__file__).resolve().parent
    test = root / 'Kivo.app'
    if executable is not None:
        # The lifecycle probe can launch a previous stage or the stapled
        # distribution copy. Unregister the actual bundle in those cases.
        app = Path(executable).resolve().parents[2]
        stage_dir = app.parent.parent if app.parent.name == 'distribution' else app.parent
        if (app.name == 'Kivo.app' and stage_dir.name.endswith('.noindex')
                and stage_dir.parent == root.parent):
            test = app
    installed=Path.home()/'Applications/Kivo.app'
    tool=Path('/System/Library/Frameworks/CoreServices.framework/Frameworks/'
              'LaunchServices.framework/Support/lsregister')
    if not root.name.endswith('.noindex') or not tool.is_file():
        return
    for bundle in (test,installed):
        info=bundle/'Contents/Info.plist'
        if bundle.is_symlink() or not info.is_file():
            return
        if plistlib.loads(info.read_bytes()).get('CFBundleIdentifier')!='day.aterrible.kivo.preview':
            return
    # Registration is independent of Spotlight indexing. Do not change
    # the user's choice of default browser or touch their profile.
    run([tool,'-u',test],stdout=DEVNULL)
    check_call([tool,'-f',installed])

def stamp(app):
    version=(app/'Contents/Resources/kivo-build').read_text()
    if len(version)!=14 or not version.isdecimal():
        raise ValueError('Missing build stamp')
    return version

def stage(parent, *, supersede=None):
    target=parent/'Kivo.app'
    queue=parent/'.KivoUpdates.noindex'
    queue.mkdir(mode=0o700,exist_ok=True)
    for directory in (parent,target,queue):
        if directory.is_symlink() or directory.stat().st_uid!=os.getuid() or directory.stat().st_mode & 0o022:
            raise PermissionError(directory)
    with tempfile.TemporaryDirectory(dir=queue) as tmp:
        new=Path(tmp)/'Kivo.app'
        check_call(['ditto','Kivo.app',new])
        check_call(['codesign','--verify','--deep','--strict','-R=identifier "day.aterrible.kivo.preview"',new])
        team=mac_sign.signed_team(target)
        candidate=mac_sign.signed_team(new)
        if team or candidate:mac_sign.verify(new,team or candidate)
        fd=os.open(queue,os.O_RDONLY)
        try:
            fcntl.flock(fd,fcntl.LOCK_EX)
            pending=queue/'Next.app'
            if stamp(new)<=stamp(target):
                raise ValueError('Already installed or older')
            if pending.is_symlink():
                raise PermissionError(pending)
            if pending.exists():
                prior=stamp(pending)
                if prior>stamp(target) and (prior!=supersede or prior>=stamp(new)):
                    raise ValueError('Another update is pending')
                # Publish atomically, like the launcher. Even on failure the old
                # queue remains usable. Only the verified new build can replace it.
                import ctypes
                swap=ctypes.CDLL(None,use_errno=True).renamex_np
                swap.argtypes=[ctypes.c_char_p,ctypes.c_char_p,ctypes.c_uint]
                if swap(os.fsencode(new),os.fsencode(pending),2):  # RENAME_SWAP
                    err=ctypes.get_errno()
                    raise OSError(err,os.strerror(err))
            else:
                new.rename(pending)
            print('Queued',stamp(pending))
        finally:
            os.close(fd)
    if parent==Path.home()/'Applications':
        restore_registration()

if __name__=='__main__':
    import argparse
    parser=argparse.ArgumentParser()
    parser.add_argument('--supersede',help='Exact build ID of an older queued local preview')
    stage(Path.home()/'Applications',supersede=parser.parse_args().supersede)
