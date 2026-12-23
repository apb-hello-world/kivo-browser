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
        assert run(js, """
          const a = m.noteBoxes().find(n => n.asset?.name === "Test.txt").asset;
          if (!await m.files.verifiedLocal(a)) return false;
          for (const size of [a.size - 1, a.size + 1, -1, 0.5, 128 * 1024 * 1024 + 1]) {
            try { await m.files.read({...a, size}); return false; }
            catch (err) { if (!/Invalid file size|File missing or damaged/.test(err.message)) throw err; }
          }
          return new TextDecoder().decode(await m.files.read(a)) === "Testing files";
        """)
        print("PASS managed reads reject mismatched or invalid lengths and preserve valid data")
        time.sleep(.7)
        print(js("""return [m.camera(),document.querySelectorAll('.canvas-file').length,
          [...document.querySelectorAll('.canvas-file img')].map(i=>[i.complete,i.naturalWidth]),
          Services.console.getMessageArray().filter(x=>/files.js|notes.js|live-cards.js/.test(x.message)).slice(-4).map(x=>x.message.slice(0,300))]"""))
        assert js("return document.querySelector('.canvas-file img')?.naturalWidth===200")
        original=js("return m.camera()")
        # Exercise CSS states without rewriting the file or its saved position.
        # The screenshot below checks the actual painted edges independently.
        js("""window.checkFrameCorners = () => {
          const file = document.querySelector('.canvas-file');
          const grip = file.querySelector('.note-grip[data-side=se]');
          const plain = file.hasAttribute('data-plain');
          const current = file.hasAttribute('data-current');
          try {
            for (const frameless of [false, true]) {
              file.toggleAttribute('data-plain', frameless);
              for (const selected of [false, true]) {
                file.toggleAttribute('data-current', selected);
                const style = window.getComputedStyle(file);
                const stroke = window.getComputedStyle(file, '::after');
                const handle = window.getComputedStyle(grip, '::after');
                const radius = parseFloat(style.borderBottomRightRadius);
                const visible = !frameless || selected || file.matches(':hover');
                if ((stroke.content !== 'none') !== visible) return 'stroke visibility';
                if (frameless !== (radius === 0)) return 'outer radius';
                if (!visible) continue;
                if (stroke.borderBottomRightRadius !== style.borderBottomRightRadius) return 'stroke radius';
                const inner = parseFloat(handle.borderBottomRightRadius);
                if (frameless ? inner !== 0 : !(inner >= 0 && inner < radius)) return 'handle radius';
              }
            }
            return 'ok';
          } finally {
            file.toggleAttribute('data-plain', plain);
            file.toggleAttribute('data-current', current);
          }
        }""")
        for zoom in [.19,.37,.64,.83,1,1.16]:
            js("const n=m.noteBoxes()[0];m.restoreCamera({x:n.x-80.3,y:n.y-90.7,zoom:"+str(zoom)+"})")
            time.sleep(.32)
            js("""const f=document.querySelector('.canvas-file');
              f.style.setProperty('--card-accent','#00ff00','important')""")
            time.sleep(.1)
            corners = js("return checkFrameCorners()")
            assert corners == "ok", (zoom, corners)
            shot=js.call("WebDriver:TakeScreenshot",full=False)["value"]
            edges=run(js,"""const img=new window.Image();img.src='data:image/png;base64,"""+shot+"""';
              await img.decode();
              const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
              const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
              const r=document.querySelector('.canvas-file').getBoundingClientRect(),k=img.width/window.innerWidth;
              function edge(x,y){
                const p=ctx.getImageData(Math.round(x*k)-3,Math.round(y*k)-3,7,7).data;
                let score=0;
                for(let i=0;i<p.length;i+=4)score=Math.max(score,p[i+1]-Math.max(p[i],p[i+2]));
                return score;
              }
              return [edge(r.x,r.y+r.height/2),edge(r.right,r.y+r.height/2),
                edge(r.x+r.width/2,r.y),edge(r.x+r.width/2,r.bottom)]""")
            assert min(edges)>42,(zoom,edges)
        print('PASS frame and handle radii, selection and four painted edges at six zoom levels')
        js("m.restoreCamera("+json.dumps(original)+")")
        time.sleep(.35)
        js("document.querySelector('.canvas-file header button:not(.file-frame-toggle)').click()")
        time.sleep(.3)
        print(js("""const b=document.querySelector('#kivo-file-menu');return [window.getComputedStyle(b).display,[...b.children].map(x=>[x.localName,x.offsetTop,x.offsetHeight])]"""))
        assert js("""const box=document.querySelector('#kivo-file-menu');
          const rows=[...box.children].map(x=>x.getBoundingClientRect());
          const commands=m.files.commands(m.noteBoxes()[0]);
          return rows.length===commands.length+1 && commands.every(([label],i)=>box.children[i+1].textContent===label)
            && rows.every((r,i)=>r.height>0 && (!i || r.top>=rows[i-1].bottom))""")
        js("document.querySelector('#kivo-file-menu').hidePopover();document.querySelector('.canvas-file .file-frame-toggle').click()")
        for zoom in [.25,1]:
            js("m.restoreCamera({...m.camera(),zoom:"+str(zoom)+"})")
            time.sleep(.3)
            assert js("""const f=document.querySelector('.canvas-file');
              const gap=2*Math.floor(m.gap/2),content=f.querySelector('.file-content');
              return (!f.querySelector('header').offsetHeight || window.getComputedStyle(f.querySelector('header')).position==='absolute') &&
                window.getComputedStyle(content.querySelector('img')).objectFit==='contain' &&
                content.offsetHeight===f.clientHeight && f.offsetWidth===f.note.w-gap &&
                Math.abs(content.offsetHeight+gap-f.note.w/2)<2""")
        x,y=js("""const f=document.querySelector('.canvas-file'),r=f.querySelector('.file-frame-toggle').getBoundingClientRect();
          return [r.x+r.width/2,r.y+r.height/2]""")
        def move(x,y,click=False):
            seq=[dict(type="pointerMove",x=round(x),y=round(y))]
            if click:seq.extend([dict(type="pointerDown",button=0),dict(type="pointerUp",button=0)])
            js.call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",parameters={"pointerType":"mouse"},actions=seq)])
        move(x,y)
        wait(js,"window.getComputedStyle(document.querySelector('.canvas-file header')).opacity==='1'")
        assert js("""const grip=document.querySelector('.canvas-file .note-grip[data-side=se]');
          return window.getComputedStyle(grip,'::after').borderBottomRightRadius==='0px'""")
        move(x,y,True)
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
        oversized=root/"too-large.kivo"
        oversized.write_bytes(b"KIVOF"+(128*1024*1024+50).to_bytes(4,"big"))
        assert run(js,"""try{
            await m.backup.readFile("""+json.dumps(str(oversized))+""",'temporary test');
          }catch(e){return e.message.includes("128 MiB");}
          return false;""")
        print("PASS oversized workspace record rejected at the header")
        # Simulate an interrupted export over a previously saved copy.
        saved=(root/"test.kivo").read_bytes()
        assert run(js,"""const read=m.files.read;
          let calls=0;
          m.files.read=async a=>{
            if(++calls===2)throw Error("fixture read interrupted");
            return read(a);
          };
          try{await m.backup.exportFile("""+dest+""",'temporary test');return false;}
          catch(e){return e.message==="fixture read interrupted";}
          finally{m.files.read=read;}""")
        assert (root/"test.kivo").read_bytes()==saved and not list(root.glob("test.kivo.*.tmp"))
        print("PASS interrupted export preserved the existing copy and removed scratch data")
    with browser(root/"first") as js:
        assert js("return m.noteBoxes().length===3")
        print('Restart OK')
    with browser(root/"second") as js:
        damaged=root/"damaged-last.kivo"
        damaged.write_bytes(saved[:-1]+bytes([saved[-1]^1]))
        # Startup may still update page titles and visit times in this profile.
        rejected=run(js,"""const membership=()=>{
            const {spaces,notes}=JSON.parse(m.database.data);
            return JSON.stringify([spaces.map(w=>w.id),notes.map(n=>n.id)]);
          };
          const before=membership();
          const cancelled=await m.backup.readFile("""+dest+""",'temporary test',()=>false);
          if(cancelled!==null)return false;
          let count=0;
          try{
            await m.backup.readFile("""+json.dumps(str(damaged))+""",'temporary test',state=>{
              count=m.files.unique(state).length;
              return true;
            });
          }catch(e){
            return [count,before===membership(),e.name];
          }
          return false;""")
        assert rejected==[2,True,"OperationError"],rejected
        assert not list((root/"second"/"kivo-files").glob("*.bin*"))
        print("PASS cancellation and damage in the last file left no restored attachments")
        run(js,"const data=await m.backup.readFile("+dest+",'temporary test');await m.database.recover(data)")
        print(run(js,"""const a=m.canvasItems.all().filter(n=>n.asset);
          return [a.length,new TextDecoder().decode(await m.files.read(a[1].asset)),await m.files.usage()]"""))
        assert js("return m.canvasItems.all().filter(n=>n.asset).length===3")
        assert js("return m.canvasItems.pointing('note:'+m.canvasItems.all().find(n=>n.asset).id).length===1")
        vault=root/"recovery-sync"
        vault.mkdir()
        local=run(js,"""const state=JSON.parse(m.database.data);
          const space=state.spaces.find(w=>w.localOnly);
          const note=state.notes.find(n=>!n.asset && n.space===space.id);
          await m.database.rememberNote(note.id,"Recovered","local history fixture");
          return [space.id,note.id];""")
        connect="m.folderSync.connect("+json.dumps(str(vault))+",'temporary recovery check',"
        assert run(js,"return await "+connect+"true,()=>true)"),js("return m.folderSync.status")
        assert not list(vault.rglob("*.asset"))
        checkpoint=js("return m.database.syncState")
        assert all(key not in checkpoint for key in local)
        js("m.folderSync.pause()")
        with browser(root/"peer") as peer:
            assert run(peer,"return await "+connect+"false,()=>true)"),peer("return m.folderSync.status")
            assert peer("return m.spaces.length===2 && !m.canvasItems.all().length")
            assert not run(peer,"return await m.database.noteVersions("+json.dumps(local[1])+")")
        print("PASS recovered workspaces, attachments and note history stayed local")
        assert run(js, """
          const tabs = gBrowser.tabs.length;
          const file = new window.File(["<title>Sample</title>"], "Sample.html", {type: "text/html"});
          const pending = m.files.dropped([file], {x: 20, y: 20});
          const choice = document.querySelector(".file-choice[open]");
          choice?.close();
          await pending;
          return !choice && gBrowser.tabs.length === tabs &&
            m.noteBoxes().some(n => n.asset?.name === file.name);
        """)
        print("PASS in-memory HTML stays a managed attachment without opening a tab")
