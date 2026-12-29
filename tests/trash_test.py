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
        js("m.collectTrash();m.library.open('Trash')")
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

        js("""window.q=s=>document.querySelector(s);
          window.second=m.makeSpace('Work');second.flows.push(m.make('Work flow'));m.spaces.push(second);
          const items=m.canvasItems;
          for (const w of [m.activeSpace(),second]) for (const archived of [true,false]) {
            items.all().push({id:crypto.randomUUID(),space:w.id,flow:w.flows[0].id,
              title:w.name+' test',body:'Content',archived,removedAt:archived?Date.now():null,x:0,y:0,w:300,h:200});
          }
          items.save();m.library.open('Notes')""")
        wait(js,"document.querySelectorAll('#kivo-library .note-row').length===2")
        assert js("return q('.kl-nav .kl-entry:last-child').libraryEntry.key==='Trash'")
        js("""window.pick=id=>{const p=q('#kivo-library .kl-identity');p.value=id;p.onchange()};
          pick(second.id)""")
        assert js("return q('.note-row').textContent.includes('Work test') && document.querySelectorAll('.note-row').length===1")
        js("m.library.open('Trash')")
        wait(js,"document.querySelectorAll('.trash-row').length===1")
        js("q('.trash-delete').click()")
        wait(js,"q('#library-form.kl-purge[open]')")
        assert js("return q('#library-form').textContent.includes('Work test')")
        js("q('#library-form [title=Cancel]').click()")
        wait(js,"!q('#library-form')")
        js("q('.trash-delete').click();q('#library-form .kl-primary').click()")
        wait(js,"!q('#library-form') && !q('.trash-row')")
        js("pick('')")
        assert js("return ![...document.querySelectorAll('.trash-row')].some(r=>r.libraryItem.space===second.id) && [...document.querySelectorAll('.trash-row')].some(r=>r.libraryItem.title===m.activeSpace().name+' test') && m.activeSpace()!==second"),js("return [m.activeSpace().name,[...document.querySelectorAll('.trash-row')].map(r=>r.libraryItem.title)]")
        print('PASS workspace filter, Cancel and permanent delete scoped to one workspace')
