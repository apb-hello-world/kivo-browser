"""Exercise expiration, reference protection and physical cleanup in a disposable profile."""
from pathlib import Path
import tempfile
from storage_test import browser,demo,wait,run
demo.PREFS+='user_pref("cardbrowser.navigation.behavior","Always open");\n'
with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    with browser(Path(tmp)) as js:
        assert js("return document.querySelector('#trash-days')?.value==='30'")
        run(js,"""const file=new window.File(['only copy'],'Report.txt');
          const [a,b]=await m.files.add([file,file]);
          const items=m.canvasItems;
          const note={id:'keep',space:m.activeSpace().id,title:'Source',x:0,y:0,w:300,h:200,
            body:items.reference('note',a.id,'Report')};
          items.all().push(note,{...note,id:'old',body:'',archived:true});
          items.save();m.collectTrash();
          items.trash(a);items.trash(b);
          window.sample=a.asset;
          for(const n of [a,b]) n.removedAt=Date.now()-31*86400000;
          items.save();
          await Promise.resolve();await m.database.snapshot();""")
        js("m.collectTrash();document.querySelector('.note-tabs button:last-child').click()")
        wait(js,"m.canvasItems.all().length===3 && document.querySelectorAll('.trash-row').length===2")
        assert js("""return !!document.querySelector('.trash-delete:disabled') &&
          m.canvasItems.all().find(n=>n.id==='old').removedAt>Date.now()-60000""")
        assert run(js,"await m.database.flush();return (await m.files.read(window.sample)).length===9")
        js("""Services.prefs.setIntPref('cardbrowser.trashDays',0);
          m.canvasItems.trash(m.noteBoxes()[0]);m.collectTrash()""")
        assert js("return m.canvasItems.all().length===3")
        js("Services.prefs.setIntPref('cardbrowser.trashDays',30)")
        wait(js,"m.canvasItems.all().length===2")
        assert run(js,"await m.database.flush();return (await m.files.read(window.sample)).length===9")
        assert run(js,"""Services.prefs.setIntPref('cardbrowser.snapshotCount',1);
          await m.database.snapshot();return (await m.files.usage()).startsWith('0 unique')""")
        print('Migration, expiry, links, Never, deduplication and snapshot-safe cleanup OK')
