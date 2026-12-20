"""Bounded three-process convergence, integrity and performance regression."""
import json
import statistics
import tempfile
import time
from itertools import permutations
from pathlib import Path
from storage_test import browser, demo, run, wait

demo.SITES=["https://fixture.invalid/"+str(i) for i in range(24)]
demo.PREFS+='user_pref("cardbrowser.firstFlight.v1",true);\n'
N=300

def check(js, expression="m.folderSync.sync()"):
    for attempt in range(5):
        ok=run(js,"return await "+expression)
        if ok or "Retry" not in js("return m.folderSync.status"):break
        time.sleep(.25)
    assert ok,(js("return m.folderSync.status"),js("return m.folderSync.review"))

def measure(js):
    values=run(js,"""const ms=[];
        for(let i=0;i<6;i++){
          const start=performance.now();
          if(!await m.folderSync.sync())throw Error(m.folderSync.status);
          ms.push(Math.round(performance.now()-start));
        }
        return ms;""")
    print("Full manual passes (ms)",values,"median",statistics.median(values))

def snapshot(js):
    return sorted(js("return m.canvasItems.all().map(n=>[n.id,n.title,n.body.slice(0,32),n.asset?.hash,!!n.archived])"))

def pause(js):
    wait(js,"(m.folderSync.pause(),m.database.syncOwner!==window)")

def change(js,key,value):
    js("m.canvasItems.all().find(n=>n.id==="+json.dumps(key)+").body="+json.dumps(value)+";m.canvasItems.save()")

with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    root=Path(tmp)
    folder=root/"Vault"
    folder.mkdir()
    def connect(create=False):
        return "m.folderSync.connect("+json.dumps(str(folder))+",'test only sync passphrase',"+json.dumps(create)+",()=>true)"
    with browser(root/"A") as a,browser(root/"B") as b,browser(root/"C") as c:
        run(a,"""const items=m.canvasItems.all(),space=m.activeSpace().id;
            for(let i=0;i<COUNT;i++)items.push({id:'stress-'+i,space,title:'Synthetic '+i,
              body:'disposable-stress-note-'+i+'x'.repeat(2048),x:10000+i*420,y:5000,w:400,h:300});
            m.canvasItems.save();
            const file=new window.File(['attachment-sentinel',new Uint8Array(2097152)],'fixture.bin');
            await m.files.add([file,file]);""".replace("COUNT",str(N)))
        for js in (a,b,c):
            check(js,connect(js==a))
        for js in (a,b,c):
            check(js)
        assert snapshot(a)==snapshot(b)==snapshot(c) and len(snapshot(a))==N+2
        assert len(list(folder.glob("*.asset")))==1
        assert len(list(folder.glob("*.replica")))==3
        assert all(b'disposable-stress-note' not in p.read_bytes() and b'attachment-sentinel' not in p.read_bytes() for p in folder.iterdir() if p.is_file())
        print("PASS three replicas, duplicate file deduplication, no fixture plaintext")
        for js in (b,c):
            pause(js)
        measure(a)
        check(b,connect())
        change(c,"stress-2","offline C")
        for i,js in enumerate((a,b)):
            change(js,"stress-"+str(i),"online "+str(i))
            check(js)
        check(c,connect())
        for js in (a,b,c):
            check(js)
        assert snapshot(a)==snapshot(b)==snapshot(c)
        assert {"offline C","online 0","online 1"} <= {row[2] for row in snapshot(a)}
        print("PASS paused third profile rejoins with independent edits")
        before=snapshot(b)
        for suffix in ("replica","asset"):
            p=next(folder.glob("*."+suffix))
            original=p.read_bytes()
            try:
                p.write_bytes(original[:24])
                assert not run(b,"return await m.folderSync.sync()")
                assert snapshot(b)==before
                assert p.read_bytes()==original[:24]
            finally:
                p.write_bytes(original)
            check(b)
        print("PASS truncated replica and asset rejected without losing local data, restored and retried")
        for i,js in enumerate((a,b,c)):
            pause(js)
            for index,order in enumerate(permutations(range(3))):
                change(js,"stress-"+str(index+3),f"draft {index}.{order[i]}")
        for js in (a,b,c):
            check(js,connect())
        for js in (c,b,a,a,b,c):
            check(js)
        rows=snapshot(a)
        drafts=sorted(row[2] for row in rows if row[2].startswith("draft"))
        assert drafts==[f"draft {i}.{j}" for i in range(6) for j in range(3)],drafts
        assert rows==snapshot(b)==snapshot(c)
        print("PASS concurrent edits converge with three drafts for each of six edit orders")
