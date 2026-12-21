"""Usage: python tests/migration_test.py path/to/Preview28/runtime/Kivo.exe"""
import sys, sqlite3, json, time, tempfile
from pathlib import Path
from storage_test import demo, browser, wait
with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    profile=Path(tmp)
    current=demo.EXE
    demo.EXE=Path(sys.argv[1]).resolve()
    with browser(profile,legacy=True) as js:
        assert js("return !m.database")
        js("""const [a,b,c]=m.flows[0].tabs;
        m.togglePin(a);m.toggleFavorite(a);m.join(c,b,'Split test');
        m.newNote(null,a);document.querySelector('#note-editor').close();
        m.logActivity("Migration","first");m.save();
        const w=m.makeSpace("Home (2)");w.flows.push(m.make("Demo"));m.spaces.push(w);m.save();
        window.extra=window.OpenBrowserWindow()""")
        wait(js,"window.extra?.CardFlows?.ready")
        js("""const o=window.extra.CardFlows;o.activeSpace().name='Home';o.flows[0].name='Independent';
        o.logActivity("Migration","second");o.save();""")
        time.sleep(2)
    demo.EXE=current
    path=profile/'kivo.sqlite'
    assert not path.exists()
    with sqlite3.connect(path) as conn:
        conn.executescript("""CREATE TABLE workspace(id INTEGER PRIMARY KEY, data TEXT NOT NULL);
            INSERT INTO workspace VALUES(0,'incomplete');
            CREATE TRIGGER fail BEFORE UPDATE ON workspace BEGIN SELECT RAISE(ABORT,'test write failure'); END;""")
    with browser(profile,failed=True) as js:
        assert js("return m.ready && !m.storageReady")
        time.sleep(1)
    with sqlite3.connect(path) as conn:
        assert conn.execute('SELECT count(*) FROM workspace WHERE id=1').fetchone()[0]==0
        conn.execute('DROP TRIGGER fail')
    with browser(profile) as js:
        data=json.loads(js("return m.database.data"))
        names=[w['name'] for w in data['spaces']]
        print("restored",names,len(data['notes']),[e['detail'] for e in data['history']])
        assert sorted(names)==['Home','Home (2)','Home (3)']
        assert len(data['notes'])==1 and len(data['history'])==2
        pages=[t for w in data['spaces'] for f in w['flows'] for t in f['pages']]
        assert len(pages)==4 and len({t['id'] for t in pages})==4
        assert len([t for t in pages if t['group']])==2
        pin=next(p for p in pages if p['pin'])
        assert pin['favorite'] and pin['id'] in data['notes'][0]['body']
        print("Preview 28 multi-window migration and retry OK")
