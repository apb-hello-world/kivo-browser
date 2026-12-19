from storage_test import browser,demo,wait,run
from pathlib import Path
import tempfile,time,json
demo.PREFS+='user_pref("cardbrowser.navigation.behavior","Always open");\n'
with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    with browser(Path(tmp)) as js:
        run(js,"""m.flows.splice(1,m.flows.length-2);m.flows[0].accent='#ff3311';
          const [n]=await m.files.add([new window.File(['test'],'sample.txt')]);
          m.canvasItems.all().push({space:n.space,id:'memo',x:40,y:50,w:360,h:260,title:'Plan',body:'content'});
          m.canvasItems.save();m.openOverview()""")
        wait(js,"document.querySelectorAll('.unassigned .flow-item').length===2")
        time.sleep(.5)
        def drag(start,end):
            def move(selector,delay):
                x,y=js("const r=document.querySelector("+json.dumps(selector)+").getBoundingClientRect();return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)]")
                return dict(type="pointerMove",duration=delay,x=x,y=y,origin="viewport")
            js.call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",parameters={"pointerType":"mouse"},actions=[
              move(start,0),dict(type="pointerDown",button=0),move(end,300),dict(type="pointerUp",button=0)])])
        drag(".flow .tile",".unassigned .label")
        assert js("return m.flows.at(-1).unassigned && m.flows.at(-1).tabs.length===1")
        drag(".unassigned .tile",".flow .label")
        assert js("return !m.flows.at(-1).tabs.length")
        js("document.querySelector('.unassigned .flow-settings').click()")
        assert js("""const box=document.querySelector('#fly-settings');
          return !box.querySelector('.delete-collection,.move-flow') && !!box.querySelector('.fly-swatches')""")
        js("document.querySelector('#fly-settings').hidePopover()")
        print("Unassigned page drag both ways and settings OK")
        drag(".unassigned .flow-item",".flow .label")
        assert js("return m.noteBoxes().find(n=>n.id==='memo').flow===m.flows[0].id")
        js("document.querySelector('.flow .item-toggle').click()")
        assert js("return document.querySelector('.flow-items').hidden")
        js("document.querySelector('.flow .item-toggle').click()")
        drag(".flow .flow-item",".unassigned .label")
        assert js("return m.noteBoxes().every(n=>!n.flow)")
        drag(".unassigned .flow-items:last-child .flow-item",".flow .label")
        assert js("return m.noteBoxes().find(n=>n.asset).flow===m.flows[0].id")
        print("Note and file drag, unassign and fold OK")
        js("""m.closeOverview();const f=m.make('Project');m.flows.push(f);
          for(const n of m.noteBoxes())m.canvasItems.assign(n,f);m.save();
          document.querySelectorAll('.note-tabs button')[1].click()""")
        assert js("return document.querySelector('.item-group-heading').textContent.includes('Project')")
        js("document.querySelectorAll('.note-tabs button')[2].click()")
        assert js("return document.querySelector('.item-group-heading').textContent.includes('Project')")
        assert run(js,"return await m.planDelete(m.flows[1]).commit(null,m.flows[0])")
        assert js("return m.noteBoxes().every(n=>n.flow===m.flows[0].id)&&m.noteBoxes().find(n=>n.id==='memo').x===40")
        assert run(js,"""const f=m.make('Project');m.flows.push(f);
          for(const n of m.noteBoxes())m.canvasItems.assign(n,f);
          return await m.planDelete(f).commit(null,'trash')""")
        assert js("return m.canvasItems.local().length===2 && !m.noteBoxes().length")
        print("Sidebars, move on delete, stable coordinates and Trash OK")
        js("m.openHistory();document.querySelector('#card-history .history-replay').click()")
        assert js("return m.noteBoxes().length===2 && m.noteBoxes().every(n=>m.canvasItems.itemFlow(n)?.name==='Project')")
        js("document.querySelector('#card-history').hidePopover();m.openOverview()")
        wait(js,"document.querySelector('#fly .flow .add-card')")
        js("document.querySelector('#fly .flow .add-card').click();document.querySelector('#add-flow-content button:nth-child(2)').click()")
        assert js("return document.querySelector('#note-editor').open && m.noteBoxes().at(-1).flow===m.flows[0].id")
        js("document.querySelector('#note-editor').close()")
        wait(js,"!document.querySelector('#note-editor').open")
        js("m.openOverview();document.querySelectorAll('#fly .flow-settings')[1].click()")
        wait(js,"document.querySelector('#fly-settings .delete-collection')")
        js("document.querySelector('#fly-settings .delete-collection').click()")
        assert js("return !!document.querySelector('#delete-collection .item-target')")
        js("document.querySelector('#delete-collection .confirm-delete').click()")
        wait(js,"m.flows.length===2 && m.flows.at(-1).unassigned")
        assert js("return m.noteBoxes().filter(n=>!n.flow).length===2")
        print("History undo, add menu, note creation and safe default deletion OK")
        js("document.querySelector('.unassigned .add-card').click();document.querySelector('#add-flow-content button').click()")
        wait(js,"m.current().unassigned && m.current().tabs.length===1")
        print("Created new web card in Unassigned")
