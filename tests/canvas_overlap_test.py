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

    with browser(Path(tmp)/"pins") as js:
        js("""m.closeOverview();m.newNote();document.querySelector('#note-editor').close();
          const board=m.board();m.freezeLayout(board);
          const [pin,a,b]=board;
          window.homeFlow=m.find(pin.t);
          const other=m.make("Other");m.flows.push(other);
          m.insert(a.t,other);m.insert(b.t,other);
          m.placeResizedCard({...pin,x:32000,y:500});
          m.placeResizedCard({...a,x:10500,y:500});
          m.placeResizedCard({...b,x:42000,y:500});
          other.cardGroups=[{id:"stack",name:"Sites",fold:true,side:true,icon:"folder",color:"#77ccff",
            ids:[a,b].map(box=>"p:"+m.identity(box.t)),stack:{x:24,y:68,w:1100,h:800}}];
          const note=m.noteBoxes()[0];m.canvasItems.assign(note,other);
          Object.assign(note,{x:11700,y:500,w:500,h:800});m.canvasItems.change();
          m.togglePin(pin.t);
          Object.assign(m.activeSpace().quickAccess,{x:10500,y:-400,w:1100,h:800});
          m.save();m.restoreCamera({x:9500,y:-800,zoom:.15});
          window.existing=board.map(({t})=>[t,m.coordinates.get(t).x,m.coordinates.get(t).y])""")
        wait(js,"m.cardGroups.frames.length===2 && m.cardGroups.hidden(existing[0][0])")
        js("""window.obstacles=[...m.cardGroups.frames,...m.noteBoxes()];
          window.addPage=()=>{m.newCard(homeFlow);return gBrowser.selectedTab;};
          window.boxOf=t=>m.board().find(b=>b.t===t);
          window.firstNew=addPage()""")
        wait(js,"m.isFitted(firstNew)")
        assert js("return m.coordinates.has(firstNew)")
        first=js("""const b=boxOf(firstNew);
          return [b.x,b.y,b.w,b.h]""")
        assert 7500<first[0]<12500 and -2500<first[1]<2000,first
        assert js("""const b=boxOf(firstNew);
          return m.find(firstNew)===homeFlow && obstacles.every(a=>
            b.x>=a.x+a.w || b.x+b.w<=a.x || b.y>=a.y+a.h || b.y+b.h<=a.y)""")
        js("window.secondNew=addPage()")
        wait(js,"m.isFitted(secondNew)")
        assert js("""const a=boxOf(firstNew),b=boxOf(secondNew);
          return existing.every(([t,x,y])=>boxOf(t).x===x && boxOf(t).y===y) &&
            ((a.y===b.y && Math.abs(b.x-a.x)===a.w+48) ||
             (a.x===b.x && Math.abs(b.y-a.y)===a.h+48))""")
        print("PASS new cards beside visible stacks and notes, then beside their flow")
        js("""for(const [i,t] of [firstNew,secondNew].entries())
            m.placeResizedCard({...boxOf(t),x:60000+i*3000,y:2000});
          m.restoreCamera({x:9500,y:-800,zoom:.15})""")
        wait(js,"m.activeSpace().canvas?.zoom===.15 && m.cardGroups.frames.length===2")
        js("window.thirdNew=addPage()")
        wait(js,"m.isFitted(thirdNew)")
        assert js("""const b=boxOf(thirdNew);
          return b.x>7500 && b.x<12500 && m.find(thirdNew)===homeFlow""")
        print("PASS offscreen flow cards do not pull new cards away from the current view")
