"""New window-sized pages must avoid canvas items and cover old overlaps."""
import tempfile
from pathlib import Path
from storage_test import browser, demo, run, wait

with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp:
    for mode in ("rows", "free"):
        with browser(Path(tmp)/mode) as js:
            run(js, """m.closeOverview();
              const c=document.createElement('canvas');c.width=c.height=400;
              const blob=await new Promise(resolve=>c.toBlob(resolve));
              await m.files.add([new window.File([blob],'sample.png',{type:'image/png'})]);
              window.imageItem=m.noteBoxes().find(n=>n.asset);
              const row=m.board(),last=row.at(-1);
              Object.assign(imageItem,{x:last.x+last.w+60,y:last.y+90,w:480,h:480,frameless:true});
              window.original=JSON.stringify([imageItem.x,imageItem.y]);
              window.initial=row.map(b=>[b.t,b.x,b.y]);
              m.canvasItems.save();""")
            if mode=="free":
                js("m.freezeLayout(m.board())")
            js("""m.newCard(m.current());window.page=gBrowser.selectedTab;
              page.linkedBrowser.loadURI(Services.io.newURI('about:addons'),
                {triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()})""")
            wait(js,"page.linkedBrowser.currentURI.spec==='about:addons' && m.mounted(page)")
            js("""window.rect=()=>m.board().find(b=>b.t===page);
                window.clearOfItems=()=>m.noteBoxes().every(n=>n.x>=rect().x+rect().w ||
                  n.y>=rect().y+rect().h || n.x+n.w<=rect().x || n.y+n.h<=rect().y);
                m.restoreCamera({x:rect().x,y:rect().y,zoom:.5})""")
            wait(js,"m.camera().zoom===.5 && !document.getElementById('canvas-notes').hidden")
            assert js("return clearOfItems() && original===JSON.stringify([imageItem.x,imageItem.y])"), mode
            assert js("return initial.every(([t,x,y])=>m.board().some(b=>b.t===t && b.x===x && b.y===y))")
            js("""Object.assign(imageItem,{x:rect().x+100,y:rect().y+100});
              m.canvasItems.save();m.focusCard(page)""")
            wait(js,"m.camera().zoom===1 && document.getElementById('canvas-notes').hidden")
            js("m.restoreCamera({x:rect().x,y:rect().y,zoom:.5})")
            wait(js,"!document.getElementById('canvas-notes').hidden && document.querySelector('.canvas-file')?.clientWidth")
            print("PASS",mode,"new card placement, aligned Add-ons Manager and zoom out")
