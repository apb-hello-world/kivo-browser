"""Time real note editing, SQLite persistence and encrypted folder Sync."""
import argparse
from contextlib import closing
import json
from pathlib import Path
import sqlite3
import statistics
import tempfile
import time

from storage_test import browser, demo, run, wait


def measure(js, label, script):
    result = run(js, """
        const frame=()=>new Promise(resolve=>window.requestAnimationFrame(()=>resolve()));
        await frame();
        const start=performance.now();
        let last=start, gap=0, active=true;
        function tick(){
            const now=performance.now();
            gap=Math.max(gap,now-last);
            last=now;
            if(active)window.requestAnimationFrame(tick);
        }
        window.requestAnimationFrame(tick);
        const data=await (async()=>{""" + script + """})();
        const ms=performance.now()-start;
        active=false;
        await frame();
        return {ms,gap,data};
    """)
    print(label, "ms", round(result["ms"], 1), "max frame gap", round(result["gap"], 1), flush=True)
    return result


def seed(js, count):
    js(f"window.noteCount={count}")
    run(js, """
        m.closeOverview();
        const notes=m.canvasItems.all(),space=m.activeSpace().id;
        for(let i=0;i<noteCount;i++){
            notes.push({id:"sample-"+i,space,title:"Note "+i,body:"disposable-"+i+"x".repeat(4096),
                x:10000+i*420,y:5000,w:400,h:300});
        }
        m.canvasItems.save();
        for(let i=0;i<Math.min(40,noteCount);i++)
            await m.database.rememberNote("sample-"+i,"Note "+i,"before "+i);
        await m.database.flush();
    """)


def type_burst(js, expected=40):
    js('m.editNote(m.canvasItems.all().find(n=>n.id==="sample-0"))')
    wait(js, "document.querySelector('#note-editor[open] textarea')")
    result = measure(js, "typing", """
        const source=document.querySelector("#note-editor textarea"), times=[];
        for(let i=0;i<40;i++){
            const start=performance.now();
            source.value+="a";
            source.dispatchEvent(new window.InputEvent("input",{bubbles:true,inputType:"insertText",data:"a"}));
            // Include the queued workspace capture in the input cost.
            await Promise.resolve();
            times.push(performance.now()-start);
            await new Promise(resolve=>window.setTimeout(resolve,40));
        }
        return times;
    """)
    times = sorted(result["data"])
    print("Input ms median / p95", round(statistics.median(times), 1), round(times[37], 1))
    js('document.querySelector("#note-editor .note-done").click()')
    wait(js, "!document.querySelector('#note-editor[open]')")
    measure(js, "flush", "await m.database.flush()")
    assert js(f'return JSON.parse(m.database.data).notes.find(n=>n.id==="sample-0").body.endsWith("a".repeat({expected}))')


def sync(js, label, expression="m.folderSync.sync()"):
    result = measure(js, label, "return await " + expression)
    assert result["data"], js("return m.folderSync.status")
    return result


def automatic_burst(a, b, replicas, connect):
    wait(b, "(m.folderSync.pause(),m.database.syncOwner!==window)")
    sync(a, "before automatic edit")
    stamps = [p.stat().st_mtime_ns for p in replicas]
    type_burst(a, expected=80)
    start = time.monotonic()
    while [p.stat().st_mtime_ns for p in replicas] == stamps:
        assert time.monotonic()-start < 15, a("return m.folderSync.status")
        time.sleep(.05)
    print("Automatic publication observed after flush (seconds)", round(time.monotonic()-start, 2))
    assert sum(p.stat().st_mtime_ns != t for p,t in zip(replicas,stamps)) == 1
    sync(b, "receive automatic edit", connect + "false,()=>true)")
    assert b('return m.canvasItems.all().find(n=>n.id==="sample-0").body.endsWith("a".repeat(80))')


def exercise(root, count, automatic):
    print("Notes", count, flush=True)
    shared = root / "vault"
    shared.mkdir()
    desktop = root / "desktop"
    connect = "m.folderSync.connect(" + json.dumps(str(shared)) + ",'disposable test passphrase',"
    with browser(desktop) as a:
        seed(a, count)
    # Count committed workspace writes only in the typing session. Install
    # and remove the trigger while Gecko has the disposable database closed.
    path = desktop / "kivo.sqlite"
    with closing(sqlite3.connect(path)) as conn:
        conn.executescript("""
            CREATE TABLE saves(id INTEGER PRIMARY KEY);
            CREATE TRIGGER saved AFTER UPDATE ON workspace
            BEGIN INSERT INTO saves VALUES(NULL); END;
        """)
    with browser(desktop) as a:
        a("m.closeOverview()")
        type_burst(a)
    with closing(sqlite3.connect(path)) as conn:
        writes = conn.execute("SELECT count(*) FROM saves").fetchone()[0]
        print("Workspace updates during typing session", writes)
        conn.executescript("DROP TRIGGER saved; DROP TABLE saves;")
        assert writes > 0
    with browser(desktop) as a:
        a("m.closeOverview()")
        history = measure(a, "history scan", "return (await m.database.syncHistories(new Map())).size")
        assert history["data"] == min(40, count)
        sync(a, "create", connect + "true,()=>true)")
        with browser(root / "peer") as b:
            sync(b, "join", connect + "false,()=>true)")
            sync(a, "merge")
            sync(b, "catch-up")
            wait(b, "(m.folderSync.pause(),m.database.syncOwner!==window)")
            replicas = list(shared.glob("*.replica"))
            assert len(replicas) == 2
            print("Replica bytes", [p.stat().st_size for p in replicas])
            sync(a, "warm")
            stamps = [p.stat().st_mtime_ns for p in replicas]
            samples = [sync(a, "unchanged") for _ in range(5)]
            assert stamps == [p.stat().st_mtime_ns for p in replicas]
            print("Unchanged median ms / median max frame gap",
                  *(round(statistics.median(s[k] for s in samples), 1) for k in ("ms", "gap")))
            a("""
                const n=m.canvasItems.all().find(n=>n.id==="sample-1");
                n.body+=" changed";
                m.canvasItems.bodyChanged(n);
            """)
            sync(a, "one edit")
            assert sum(p.stat().st_mtime_ns != t for p,t in zip(replicas,stamps)) == 1
            sync(b, "receive", connect + "false,()=>true)")
            assert run(b, """
                const notes=m.canvasItems.all();
                return notes.find(n=>n.id==="sample-0").body.endsWith("a".repeat(40)) &&
                    notes.find(n=>n.id==="sample-1").body.endsWith(" changed") &&
                    (await m.database.noteVersions("sample-0")).some(v=>v.body==="before 0");
            """)
            if automatic:
                automatic_burst(a, b, replicas, connect)
            for js in (a, b):
                wait(js, "(m.folderSync.pause(),m.database.syncOwner!==window)")
                assert js("return !m.storageError && !m.database.error && m.canvasItems.all().length") == count
    with closing(sqlite3.connect(path)) as conn:
        assert conn.execute("PRAGMA quick_check").fetchone() == ("ok",)
        state = json.loads(conn.execute("SELECT data FROM workspace WHERE id=1").fetchone()[0])
        notes = {n["id"]: n["body"] for n in state["notes"]}
        assert len(notes) == count and notes["sample-1"].endswith(" changed")
    with browser(desktop) as js:
        assert js('return m.canvasItems.all().find(n=>n.id==="sample-0").body.endsWith("a".repeat(40))')
    print("PASS note edits, replica writes, history, SQLite and restart", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--notes", type=int, default=1000)
    parser.add_argument("--automatic", action="store_true",
                        help="Type a second burst while connected and wait for automatic publication")
    args = parser.parse_args()
    if args.notes < 2:
        parser.error("Use at least two notes")
    demo.SITES = ["about:blank"]
    demo.PREFS += 'user_pref("cardbrowser.firstFlight.v1",true);\n'
    with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp:
        exercise(Path(tmp), args.notes, args.automatic)
