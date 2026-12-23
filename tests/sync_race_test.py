"""Two real Kivo processes sharing only a disposable encrypted folder."""
import json
import os
from pathlib import Path
import tempfile
import time

from storage_test import browser, demo, run, wait


def sync(js, expression="m.folderSync.sync()"):
    assert run(js, "return await " + expression), js("return m.folderSync.status")


def edit(js, body):
    js("m.canvasItems.all().find(n=>n.id==='race-note').body=" + json.dumps(body) +
       ";m.canvasItems.save()")


def bodies(js):
    return sorted(js("return m.canvasItems.all().map(n=>n.body)"))


def revisions(js):
    return run(js, "return (await m.database.noteVersions('race-note')).map(v=>v.body)")


def block_publish(js):
    # Hold the real sync pass between SQLite commit and folder publication.
    js("""window.savedApply=m.database.applySync;
        window.releasePublish=null;
        m.database.applySync=async function(...args) {
          await window.savedApply.apply(this,args);
          this.applySync=window.savedApply;
          await new Promise(resolve=>window.releasePublish=resolve);
        };
        window.result=null;
        m.folderSync.sync().then(ok=>window.result=ok)""")
    wait(js, "window.releasePublish")


with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp:
    root = Path(tmp)
    folder = root / "Shared"
    folder.mkdir()
    connect = "m.folderSync.connect(" + json.dumps(str(folder)) + ",'throwaway test phrase',true,()=>true)"
    with browser(root / "Desktop") as a, browser(root / "Laptop") as b:
        a("""m.canvasItems.all().push({id:'race-note',title:'Test',body:'initial',
            x:10,y:10,w:400,h:300,space:m.activeSpace().id});m.canvasItems.save()""")
        sync(a, connect)
        target = next(folder.glob("*.replica"))
        sync(b, connect.replace(",true,", ",false,"))
        sync(a)
        sync(b)
        assert bodies(b) == ["initial"]
        edit(a, "first")
        edit(b, "other")
        for js in (a, b):
            block_publish(js)
        for js in (a, b):
            js("window.releasePublish()")
        for js in (a, b):
            wait(js, "window.result!==null")
            assert js("return window.result"), js("return m.folderSync.status")
        for js in (a, b, a, b):
            sync(js)
        assert bodies(a) == bodies(b) == ["first", "other"]
        print("PASS concurrent publication preserves both drafts exactly once")
        edit(a, "retry")
        previous = target.read_bytes()
        block_publish(a)
        folder.rename(root / "Disconnected")
        a("window.releasePublish()")
        wait(a, "window.result===false")
        assert not folder.exists()
        (root / "Disconnected").rename(folder)
        assert target.read_bytes() == previous
        sync(a)
        sync(b)
        assert bodies(a) == bodies(b) and "retry" in bodies(b)
        print("PASS disconnect after checkpoint, retry without losing the pending edit")
        sync(a)
        sync(b)
        # Receiving "retry" checkpoints the previous live body on B after
        # planning its outgoing replica. Propagate that history before sizing
        # the file so only the equal-length body changes in the next pass.
        print("Revisions before size check", revisions(a), revisions(b))
        sync(a)
        assert "first" in revisions(b) and revisions(a) == revisions(b)
        stamp = target.stat()
        edit(a, "later")
        sync(a)
        a("m.folderSync.pause()")
        assert target.stat().st_size == stamp.st_size, (stamp.st_size, target.stat().st_size)
        os.utime(target, ns=(stamp.st_atime_ns, stamp.st_mtime_ns))
        for _ in range(65):
            if "later" in bodies(b):
                break
            time.sleep(.25)
        assert bodies(a) == bodies(b), (bodies(a), bodies(b), b("return m.folderSync.status"))
        print("PASS automatic sync sees same-size replacement with preserved timestamp")
