"""Managed attachments and cross-profile recovery in disposable Kivo windows."""
from storage_test import browser,demo,wait,run
import tempfile,time,json
from pathlib import Path
demo.PREFS+='user_pref("cardbrowser.navigation.behavior","Always open");\n'
with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    root=Path(tmp)
    dest=json.dumps(str(root/"test.kivo"))
    with browser(root/"first") as js:
        print(run(js,"""const c=document.createElement('canvas');c.width=200;c.height=100;
          c.getContext('2d').fillRect(20,10,100,40);
          const pic=new window.File([await new Promise(r=>c.toBlob(r))],'Sample.png');
          const text=new window.File(['Testing files'],'Test.txt');
          const files=await m.files.add([pic,text,pic],null,m.flows[0].tabs[0]);
          await m.files.preview(files[0].asset);
          return [await m.files.usage(),files.map(n=>[n.title,n.w,n.h]),m.notesFor(m.flows[0].tabs[0]).length]"""))
        time.sleep(.7)
        print(js("""return [m.camera(),document.querySelectorAll('.canvas-file').length,
          [...document.querySelectorAll('.canvas-file img')].map(i=>[i.complete,i.naturalWidth]),
          Services.console.getMessageArray().filter(x=>/files.js|notes.js|live-cards.js/.test(x.message)).slice(-4).map(x=>x.message.slice(0,300))]"""))
        assert js("return document.querySelector('.canvas-file img')?.naturalWidth===200")
        js("document.querySelector('.canvas-file header button').click()")
        time.sleep(.3)
        print(js("""const b=document.querySelector('#kivo-file-menu');return [window.getComputedStyle(b).display,[...b.children].map(x=>[x.localName,x.offsetTop,x.offsetHeight])]"""))
        assert js("""const box=document.querySelector('#kivo-file-menu');
          const rows=[...box.children].map(x=>x.getBoundingClientRect());
          const commands=m.files.commands(m.noteBoxes()[0]);
          return rows.length===commands.length+1 && commands.every(([label],i)=>box.children[i+1].textContent===label)
            && rows.every((r,i)=>r.height>0 && (!i || r.top>=rows[i-1].bottom))""")
        js("document.querySelector('#kivo-file-menu').hidePopover();m.files.commands(m.noteBoxes()[0]).find(([name])=>name==='Hide frame')[1]()")
        for zoom in [.25,1]:
            js("m.restoreCamera({...m.camera(),zoom:"+str(zoom)+"})")
            time.sleep(.3)
            assert js("""const f=document.querySelector('.canvas-file');
              const gap=2*Math.floor(m.gap/2),content=f.querySelector('.file-content');
              return window.getComputedStyle(f.querySelector('header')).display==='none' &&
                window.getComputedStyle(content.querySelector('img')).objectFit==='contain' &&
                content.offsetHeight===f.clientHeight && f.offsetWidth===f.note.w-gap &&
                Math.abs(content.offsetHeight+gap-f.note.w/2)<2""")
        js("m.files.commands(m.noteBoxes()[0]).find(([name])=>name==='Show frame')[1]()")
        wait(js,"document.querySelector('.canvas-file header').offsetHeight===44")
        print('File menu and image frames OK')
        js("m.library.open('Files')")
        assert js("return document.querySelectorAll('.file-row').length===3")
        js("m.files.open(m.noteBoxes()[0])")
        wait(js,"document.querySelector('.file-dialog img')?.naturalWidth===200")
        js("document.querySelector('.file-dialog').close();window.two=window.OpenBrowserWindow()")
        wait(js,"window.two?.CardFlows?.storageReady && window.two.CardFlows.noteBoxes().length===3")
        js("m.files.commands(m.noteBoxes().at(-1)).at(-1)[1]()")
        wait(js,"window.two.CardFlows.noteBoxes().length===2")
        js("m.library.open('Trash')")
        wait(js,"document.querySelectorAll('.trash-row').length===1")
        assert js("return !!document.querySelector('.trash-restore')")
        js("window.two.close()")
        time.sleep(.5)
        js("""m.newNote();
          const src=document.querySelector('#note-editor textarea');
          src.value='/embed';src.dispatchEvent(new window.Event('input'));
          document.querySelector('.note-suggestions button').click();
          document.querySelector('.note-suggestions button').click()""")
        wait(js,"document.querySelector('#note-editor .file-embed img')?.naturalWidth===200")
        js("document.querySelector('#note-editor').close()")
        time.sleep(.5)
        assert js("return m.canvasItems.pointing('note:'+m.noteBoxes()[0].id).length===1")
        print('Slash command, embedded image and backlink OK')
        run(js,"await m.backup.exportFile("+dest+",'temporary test')")
        print('Saved encrypted export')
        damaged=root/"truncated.kivo"
        damaged.write_bytes((root/"test.kivo").read_bytes()[:-1])
        assert run(js,"""let asked=false;
          try{await m.backup.readFile("""+json.dumps(str(damaged))+""",'temporary test',()=>{asked=true;return true;});}
          catch(e){return !asked && e.message.includes('Incomplete');}
          return false;""")
        print("PASS incomplete archive rejected before confirmation")
    with browser(root/"first") as js:
        assert js("return m.noteBoxes().length===3")
        print('Restart OK')
    with browser(root/"second") as js:
        run(js,"const data=await m.backup.readFile("+dest+",'temporary test');await m.database.recover(data)")
        print(run(js,"""const a=m.canvasItems.all().filter(n=>n.asset);
          return [a.length,new TextDecoder().decode(await m.files.read(a[1].asset)),await m.files.usage()]"""))
        assert js("return m.canvasItems.all().filter(n=>n.asset).length===3")
        assert js("return m.canvasItems.pointing('note:'+m.canvasItems.all().find(n=>n.asset).id).length===1")
