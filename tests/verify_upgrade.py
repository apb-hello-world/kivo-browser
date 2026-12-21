"""Read only. Compare Kivo membership with the pre-upgrade session, printing counts only."""
from storage_test import demo, browser, run
from pathlib import Path
import json, tempfile, sys, sqlite3
session=Path(sys.argv[1]).resolve()
stage=Path('dist/stage.txt').read_text().strip()
demo.EXE=Path(stage)/"runtime/Kivo.exe"
demo.SITES=["about:blank"]
demo.PREFS+='user_pref("cardbrowser.firstFlight.v1",true);\n'
with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    with browser(Path(tmp)) as js:
        js("""const box=document.querySelector('#card-options');box.showPopover();
          box.querySelector('[aria-controls=settings-Backups], [aria-controls=settings-backups]').click();""")
        assert js("return document.querySelector('#settings-backups').getBoundingClientRect().height>0")
        print('Packaged backup controls visible')
        before=run(js,"""const data=await IOUtils.readJSON("""+json.dumps(str(session))+""",{decompress:true});
          return data.windows.filter(w=>!w.isPrivate).map(w=>{
            const read=k=>JSON.parse(w.extData?.[k]||'[]');
            const spaces=read('cardbrowser-flows-v1');
            return {spaces:spaces.map(w=>w.id),flows:spaces.flatMap(w=>w.flows.map(f=>f.id)),
              notes:read('kivo-markdown-notes-v1').map(n=>n.id),
              history:read('cardbrowser-actions-v1').map(e=>e.time),
              pins:w.tabs.filter(t=>t.extData?.['cardbrowser-essential']).length,
              pages:w.tabs.map(t=>t.extData?.['cardbrowser-page-id'])}
          })""")
        for row in before:
            print("source", {k:len(v) if isinstance(v,list) else v for k,v in row.items()})
if len(sys.argv)>2:
    with sqlite3.connect(Path(sys.argv[2]).resolve().as_uri()+"?mode=ro",uri=True) as conn:
        assert conn.execute("PRAGMA quick_check").fetchone()==("ok",)
        data=json.loads(conn.execute("SELECT data FROM workspace WHERE id=1").fetchone()[0])
    flows=[f for w in data['spaces'] for f in w['flows']]
    pages=[p for f in flows for p in f['pages']]
    fields=dict(spaces=data['spaces'],flows=flows,pages=pages,notes=data['notes'],history=data['history'])
    print("destination",{k:len(v) for k,v in fields.items()},'pins',sum(bool(t['pin']) for t in pages))
    for k,items in fields.items():
        expected={item for w in before for item in w[k] if item}
        assert expected.issubset({i['time' if k=='history' else 'id'] for i in items}),k
    assert sum(w['pins'] for w in before)==sum(bool(t['pin']) for t in pages)
    print('Database integrity, identities and pin count OK')
