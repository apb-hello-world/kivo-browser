"""Run with the previous runtime and the candidate, using only a temporary profile."""
from pathlib import Path
import os, tempfile
from storage_test import demo, browser, run, wait

candidate=demo.EXE
with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    root=Path(tmp)
    demo.EXE=Path(os.environ["KIVO_PREVIOUS_RUNTIME"]).resolve()
    with browser(root) as js:
        assert js("return !m.flows.some(f=>f.unassigned)")
        run(js,"""const [file]=await m.files.add([new window.File(['test'],'sample.txt')]);
          m.canvasItems.all().push({space:file.space,id:'memo',x:40,y:50,w:360,h:260,title:'Plan',body:'content'});
          m.canvasItems.save();await m.database.flush()""")
        original=js("return m.flows.map(f=>[f.id,f.tabs.map(t=>m.identity(t))])")
    demo.EXE=candidate
    with browser(root) as js:
        assert js("return m.flows.slice(0,-1).map(f=>[f.id,f.tabs.map(t=>m.identity(t))])")==original
        assert js("return m.noteBoxes().length===2 && m.noteBoxes().every(n=>m.canvasItems.itemFlow(n).unassigned)")
        run(js,"""const f=m.flows.at(-1);f.accent='#cc7700';
          m.moveCard(m.flows[0].tabs[1],f);m.save();await m.database.flush()""")
        loose=js("return m.flows.at(-1).id")
    with browser(root) as js:
        assert js("return m.flows.at(-1).id")==loose
        assert js("return m.flows.filter(f=>f.unassigned).length===1 && m.flows.at(-1).tabs.length===1 && m.flows.at(-1).accent==='#cc7700'")
        print('Upgrade retained web pages, notes and files. Unassigned web card and accent survived restart.')
