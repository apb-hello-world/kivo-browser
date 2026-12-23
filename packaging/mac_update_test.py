"""Run on Mac inside the new build directory with the previous bundle as argument."""
import sys
from storage_test import demo,browser
from mac_stage import stamp,stage
from pathlib import Path
import tempfile,os,subprocess,time,signal
os.environ['MOZ_HEADLESS']='1'
demo.PREFS+='user_pref("cardbrowser.firstFlight.v1", true);\nuser_pref("cardbrowser.update.test",true);\n'
demo.SITES=['about:blank']
with tempfile.TemporaryDirectory(dir=demo.ROOT) as t:
    parent=Path(t)/'Applications'
    parent.mkdir()
    app=parent/'Kivo.app'
    profile=Path(t)/'profile'
    subprocess.check_call(['ditto',sys.argv[1],app])
    previous=stamp(app)
    demo.EXE=app/'Contents/MacOS/Kivo'
    new=stamp(Path('Kivo.app'))
    def pids():
        lines=subprocess.check_output(['ps','-axo','pid,command'],text=True).splitlines()
        return [int(line.split()[0]) for line in lines if line.strip().split(None,1)[-1].startswith(str(demo.EXE.parent/'firefox')+' ') and str(profile) in line]
    try:
        with browser(profile) as js:
            pid=js('return Services.appinfo.processID')
            print('VERSION',js('return [Services.appinfo.appBuildID,Services.dirsvc.get("XREExeF",Ci.nsIFile).path]'),pid)
            assert js('return Services.appinfo.appBuildID')==stamp(app)
            # Exercise replacement of the retained previous bundle.
            queue=parent/'.KivoUpdates.noindex'
            queue.mkdir(mode=0o700)
            subprocess.check_call(['ditto',app,queue/'Next.app'])
            stage(parent)
            assert stamp(queue/'Next.app')==new
            for i in range(100):
                if js('return !!document.querySelector(".kl-update")'):break
                time.sleep(.2)
            print('NOTICE',js('return document.querySelector(".kl-update")?.textContent'))
            assert js('return !!document.querySelector(".kl-update .kl-row button")')
            js('document.querySelector(".kl-update .kl-row button").click()')
            time.sleep(3)
    except (EOFError,ConnectionError):
        pass
    try:
        for i in range(100):
            if stamp(app)==new and pids() and new in (profile/'compatibility.ini').read_text():break
            time.sleep(.2)
        print('RESULT',stamp(app),new,pids(),(profile/'compatibility.ini').read_text()[:80])
        assert stamp(app)==new and pids() and pid not in pids() and new in (profile/'compatibility.ini').read_text()
        assert stamp(queue/'Next.app')==previous
        print('PASS restart')
    finally:
        for p in pids():os.kill(p,signal.SIGTERM)
        time.sleep(2)
