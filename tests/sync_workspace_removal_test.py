"""A remote workspace deletion offers one local choice, even with live pages."""
from pathlib import Path
import json
import tempfile
import time

from storage_test import browser, demo, run, wait

demo.use_staged_runtime()


def sync(js, expression="m.folderSync.sync()"):
    assert run(js, "return await " + expression), js("return m.folderSync.status")


def exercise(keep):
    with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp:
        root = Path(tmp)
        vault = root / "Shared"
        vault.mkdir()
        connect = "m.folderSync.connect(" + json.dumps(str(vault)) + ",'temporary sync fixture',false,()=>true)"
        with browser(root / "first") as a, browser(root / "second") as b:
            a("""
                const space=m.activeSpace(),flow=m.flows[0];
                space.name="Project";
                window.projectId=space.id;
                window.originalTab=window.gBrowser.selectedTab;
                m.canvasItems.all().push({id:"draft",title:"Draft",body:"Project text",
                    space:space.id,flow:flow.id,x:32,y:64,w:320,h:320});
                m.canvasItems.save();
                m.save();
            """)
            b("m.activeSpace().name='Remaining';m.save()")
            sync(a, connect.replace(",false,", ",true,"))
            sync(b, connect)
            sync(a)
            # Drop the workspace and its notes together, as Delete everywhere
            # does on iOS. Let the actual sync engine generate the tombstones.
            run(b, """
                await m.database.flush();
                const db=m.database, data=JSON.parse(db.data);
                const id=data.spaces.find(s=>s.name==="Project").id;
                data.spaces=data.spaces.filter(s=>s.id!==id);
                data.notes=data.notes.filter(n=>n.space!==id);
                await db.applySync(db.data,JSON.stringify(data),db.syncState);
            """)
            sync(b)
            if keep:
                a("window.removalDone=null;m.folderSync.sync().then(ok=>window.removalDone=ok)")
            # Exercise automatic delivery on the other path.
            for _ in range(60):
                if a("return !!document.querySelector('dialog.workspace-removal[open]')"):
                    break
                time.sleep(.5)
            else:
                raise AssertionError(a("return m.folderSync.status"))
            assert a("return document.querySelector('.workspace-removal').textContent.includes('Project')")
            assert a("return [...document.querySelectorAll('.workspace-removal button')].map(b=>b.textContent)") == [
                "Remove from this device", "Keep local copy"]
            a("document.querySelectorAll('.workspace-removal button')[" + str(int(keep)) + "].click()")
            if keep:
                wait(a, "window.removalDone!==null")
                assert a("return window.removalDone"), a("return [m.folderSync.status,m.folderSync.review]")
            else:
                wait(a, "!m.spaces.some(w=>w.id===window.projectId)")
            for _ in range(2):
                sync(b)
                sync(a)
            assert not b("return m.spaces.some(w=>w.name==='Project') || m.canvasItems.all().some(n=>n.id==='draft')")
            assert a("""const rows=new Map(JSON.parse(m.database.syncState).rows);
                return rows.get('space/'+window.projectId)?.data===null && rows.get('note/draft')?.data===null""")
            assert a("return JSON.parse(m.database.data).spaces.some(w=>w.id===window.projectId && w.localOnly)") == keep
            assert a("return m.spaces.some(w=>w.name==='Project')") == keep
            assert a("return m.canvasItems.all().some(n=>n.id==='draft'&&n.body==='Project text')") == keep
            if keep:
                assert a("return m.activeSpace().localOnly && window.originalTab===window.gBrowser.selectedTab")
            assert a("return m.spaces.some(w=>w.name==='Remaining') && !m.folderSync.review")
            print("PASS workspace deletion,", "keep local" if keep else "remove here")


if __name__ == "__main__":
    exercise(True)
    exercise(False)
