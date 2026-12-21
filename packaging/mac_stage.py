"""Queue a locally built preview on the Mac. Never use for untrusted artifacts."""
from pathlib import Path
from subprocess import check_call
import mac_sign
import fcntl
import os
import tempfile

def stamp(app):
    version=(app/'Contents/Resources/kivo-build').read_text()
    if len(version)!=14 or not version.isdecimal():
        raise ValueError('Missing build stamp')
    return version

def stage(parent):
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
            if pending.exists():
                if stamp(pending)>stamp(target):
                    raise ValueError('Another update is pending')
                pending.rename(Path(tmp)/'previous.app')
            new.rename(pending)
            print('Queued',stamp(pending))
        finally:
            os.close(fd)

if __name__=='__main__':
    stage(Path.home()/'Applications')
