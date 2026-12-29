"""Link delivery while a desktop profile protects an open card at unlock."""
from pathlib import Path
import json
import sys
import tempfile
import threading
from wsgiref.simple_server import make_server

from cloud_perf import Probe, Quiet, VAULT, init, sync
from storage_test import browser, demo, run, wait


def exercise(root, probe, port):
    with browser(root/"desktop") as a, browser(root/"other") as b:
        init(a, port, probe.enroll(port, "desktop"))
        init(b, port, probe.enroll(port, "other"))
        a("m.activeSpace().name='Desktop';m.save()")
        sync(a, True)
        selected = json.dumps(a("return m.identity(gBrowser.selectedTab)"))
        tab = "m.spaces.flatMap(s=>s.flows.flatMap(f=>f.tabs)).find(t=>m.identity(t)===" + selected + ")"
        a("m.folderSync.pause();window.working=gBrowser.selectedTab;window.guard=m.protectRemoteClose;m.protectRemoteClose=t=>t===window.working")
        sync(b, False)
        b("gBrowser.removeTab(" + tab + ",{animate:false})")
        wait(b, "!(" + tab + ")")
        sync(b)
        assert run(a, f'return await m.folderSync.connect("{VAULT}","disposable sync phrase",false,()=>true)')
        wait(a, "document.querySelector('#sync-close-notice')")
        assert a("return m.folderSync.devices().length===1")
        assert run(a, "return await m.folderSync.send('all','https://example.invalid/out','Outgoing')")
        wait(b, "document.querySelector('.kl-delivery')")
        assert not b("return !!" + tab)
        assert run(b, "return await m.folderSync.send('all','https://example.invalid/in','Incoming')")
        sync(b)
        a("window.dispatchEvent(new window.Event('activate'))")
        wait(a, "document.querySelector('.kl-delivery')")
        assert a("return !m.folderSync.review && !!" + tab)
        print("PASS Cloud links both ways while the open page awaits a decision")
        a("""[...document.querySelectorAll('#sync-close-notice button')]
            .find(x=>x.textContent==='Close here').click()""")
        wait(a, "!document.querySelector('#sync-close-notice') && !(" + tab + ")")
        for js in (b, a, b):
            sync(js)
            assert not js("return !!" + tab)
            assert len(run(js, "return await m.folderSync.received()")) == 1
        print("PASS Close here removes the card with no resurrection or repeat delivery")
        a("m.protectRemoteClose=window.guard")
        assert a("return !m.protectRemoteClose(gBrowser.selectedTab)")
        selected = json.dumps(a("return m.identity(gBrowser.selectedTab)"))
        tab = "m.spaces.flatMap(s=>s.flows.flatMap(f=>f.tabs)).find(t=>m.identity(t)===" + selected + ")"
        assert b("return !!" + tab)
        b("gBrowser.removeTab(" + tab + ",{animate:false})")
        wait(b, "!(" + tab + ")")
        sync(b)
        sync(a)
        wait(a, "!(" + tab + ")")
        assert a("return !m.folderSync.review && !document.querySelector('#sync-close-notice')")
        print("PASS ordinary selected card closes without a review or a prompt")


if __name__ == "__main__":
    sys.path.insert(0, str(Path(sys.argv[1]).resolve()))
    import cloud

    demo.use_staged_runtime()
    with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp:
        cloud.DB = str(Path(tmp)/"handoff.db")
        cloud.initialize()
        with cloud.database() as db:
            db.execute("INSERT INTO accounts VALUES (?,?)", ("bench", 64 << 20))
        probe = Probe(cloud)
        with make_server("127.0.0.1", 0, probe, handler_class=Quiet) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            try:
                exercise(Path(tmp), probe, server.server_port)
            finally:
                server.shutdown()
