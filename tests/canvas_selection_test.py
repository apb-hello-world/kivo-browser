"""Exercise the actual canvas with Marionette mouse input and a disposable profile."""
from storage_test import demo, browser, run, wait
from pathlib import Path
import tempfile, time

demo.SITES=["https://example.invalid/"+str(i) for i in range(3)]
demo.PREFS+='user_pref("cardbrowser.firstFlight.v1",true);\nuser_pref("cardbrowser.gridSnap",false);\n'
with tempfile.TemporaryDirectory(dir=demo.ROOT) as t,browser(Path(t)/"profile") as js:
    time.sleep(.7)
    js("""window.q=s=>document.querySelector(s);
      window.bar=()=>q('#canvas-selection');
      window.act=name=>[...bar().querySelectorAll('button')].find(b=>b.textContent.startsWith(name)).click();
      m.newNote();q('#note-editor').close()""")
    time.sleep(.3)
    run(js,"""await m.files.add([new window.File(['test'],'File.txt')],null);
      window.dest=m.make("Test flow");m.flows.push(dest);
      const cards=m.board();window.tabs=cards.map(b=>b.t);m.freezeLayout(cards);
      for(const [i,b] of cards.entries()){
        m.sizeCard(b.t,480,360);
        m.placeResizedCard({...b,x:400+i*600,y:400});
      }
      for(const [i,n] of m.noteBoxes().entries())Object.assign(n,{x:400+i*600,y:900,w:416,h:328});
      m.canvasItems.change();m.save();m.restoreCamera({x:0,y:0,zoom:.25});
      window.pos=()=>[...m.board(),...m.noteBoxes()].map(b=>[b.x,b.y]);
      return true""")
    wait(js,"q('.map-tile') && q('.canvas-file')")
    js("""window.renameMenu=()=>{
      window.renameTab??=q('.map-tile').cardTab;
      [...document.querySelectorAll('.map-tile')].find(b=>b.cardTab===renameTab).dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:150,clientY:150}));
      q('#card-menu [data-action=rename]').click();
    }; renameMenu();const field=q('#card-menu form input');field.value='Test alias';field.form.requestSubmit()""")
    wait(js,"m.board().some(b=>m.cardName(b.t)==='Test alias')")
    time.sleep(.25)
    js("renameMenu();q('#card-menu [data-action=reset-name]').click()")
    assert js("return !m.board().some(b=>m.cardName(b.t)==='Test alias')")
    js("q('#card-settings').click();q('[aria-controls=settings-canvas]').click()")
    wait(js,"q('#canvas-wheel-step')?.clientWidth>0")
    assert js("""const field=q('#canvas-wheel-step');
        return field.value==='50' && !!field.parentNode.querySelector('svg') &&
          getComputedStyle(field).appearance==='none' && !field.closest('label')""")
    js("q('#card-options header button').click()")
    assert js("""
        const d=m.canvasInput.wheelDelta;
        const pixel=deltaY=>({deltaMode:0,deltaX:0,deltaY});
        return d({deltaMode:1},100,false)===50 && d(pixel(3),3,false)===3 &&
          d(pixel(10),10,true)===10 && d(pixel(50),50,true)===(Services.appinfo.OS==='Darwin'?20:50)""")
    print("PASS card name, reset and wheel step")
    time.sleep(.5)
    x,y=js("const r=gBrowser.tabpanels.getBoundingClientRect();return [Math.round(r.x),Math.round(r.y)]")
    def key(code,down):
        js.call("WebDriver:PerformActions",actions=[dict(type="key",id="kbd",actions=[
            dict(type="keyDown" if down else "keyUp",value=chr(code))])])
    def drag(a,b,c,d,shift=False,cancel=False):
        def move(i,j,ms=0):return dict(type="pointerMove",x=x+i,y=y+j,duration=ms)
        def mouse(actions):
            js.call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",parameters={"pointerType":"mouse"},actions=actions)])
        if shift:key(0xe008,True)
        mouse([move(a,b),dict(type="pointerDown",button=0),move(c,d,160)])
        if cancel:
            key(0xe00c,True)
            key(0xe00c,False)
        mouse([dict(type="pointerUp",button=0)])
        if shift:key(0xe008,False)
        time.sleep(.25)
    assert js("return m.connect(tabs[0],tabs[1])")
    js("m.redrawBoard()")
    wait(js,"q('#connection-lines path.related')")
    def hover(dx,dy,menu=False):
        steps=[dict(type="pointerMove",x=x+dx,y=y+dy,duration=60)]
        if menu:steps.extend(dict(type=t,button=2) for t in ("pointerDown","pointerUp"))
        js.call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",parameters={"pointerType":"mouse"},actions=steps)])
    line="return q('#connection-lines path.related').getAttribute('d')"
    original=js(line)
    js("Services.prefs.setBoolPref('cardbrowser.gridSnap',true);m.redrawBoard()")
    wait(js,"q('#connection-lines path.related').getAttribute('d').includes(',144 ')")
    drag(235,144,235,171)
    assert ',168 ' in js(line),js(line)
    modifier=0xe03d if js("return Services.appinfo.OS==='Darwin'") else 0xe009
    key(modifier,True)
    drag(235,168,235,179)
    key(modifier,False)
    assert ',179 ' in js(line),js(line)
    hover(235,179,True)
    wait(js,"q('#canvas-menu:popover-open')")
    js("q('#canvas-menu button').click();Services.prefs.setBoolPref('cardbrowser.gridSnap',false);m.redrawBoard()")
    wait(js,"q('#connection-lines path.related').getAttribute('d')==="+repr(original))
    print("PASS grid-based automatic and dragged lines, platform modifier and disabled snapping")
    for dx in (232,238):
        hover(dx,151)
        grip=js("const r=q('#wire-overlay circle').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]")
        assert abs(grip[0]-x-dx)<1 and abs(grip[1]-y-145)<1,(original,grip,x,y)
    drag(235,145,235,168,cancel=True)
    assert js(line)==original
    drag(235,145,235,168)
    assert js(line)!=original and js("return bar().hidden"),js(line)
    hover(235,168,True)
    wait(js,"q('#canvas-menu:popover-open')")
    assert js("return q('#canvas-menu button').textContent==='Reset entire connection'")
    js("q('#canvas-menu button').click()")
    wait(js,"q('#connection-lines path.related').getAttribute('d')==="+repr(original))
    drag(224,145,224,180)
    assert "Q" in js(line),js(line)
    hover(235,180)
    assert js("return gBrowser.tabpanels.getAttribute('data-bend')==='corner'"),js(line)
    grip=js("const r=q('#wire-overlay circle').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]")
    assert abs(grip[0]-x-231)<1 and abs(grip[1]-y-176)<1,(grip,x,y,js(line))
    hover(235,180,True)
    wait(js,"q('#canvas-menu:popover-open')")
    assert js("return q('#canvas-menu button').textContent==='Remove bend'")
    js("q('#canvas-menu button').click()")
    wait(js,"q('#connection-lines path.related').getAttribute('d')==="+repr(original))
    hover(235,145,True)
    wait(js,"q('#canvas-menu:popover-open')")
    assert js("return q('#canvas-menu button').textContent==='Remove connection'")
    js("q('#canvas-menu button').click()")
    wait(js,"!q('#connection-lines path.related') && m.graph().cards.length===3")
    print("PASS grip projection, canceled and saved line drag, reset and unlink without closing cards")
    before=js("return pos()")
    drag(60,60,375,330)
    print("selection",js("return [bar().hidden,bar().innerText,pos(),m.camera(),document.elementFromPoint("+str(x+60)+","+str(y+60)+").id]"))
    assert js("return !bar().hidden && bar().firstChild.textContent==='4 selected'")
    js("m.restoreCamera({x:350,y:350,zoom:1})")
    wait(js,"q('.live-card[data-picked]')")
    time.sleep(.4)
    drag(170,180,200,210)
    assert js("return pos()[0]")==[430,430],js("return pos()")
    js("act('Undo');m.restoreCamera({x:0,y:0,zoom:.25})")
    time.sleep(.4)
    print("PASS drag from selected live page body")
    drag(140,260,160,275)
    moved=[[a+80,b+60] if i!=2 else [a,b] for i,(a,b) in enumerate(before)]
    print("move",js("return pos()"))
    assert js("return pos()")==moved
    js("act('Undo')")
    time.sleep(.3)
    assert js("return pos()")==before
    drag(590,390,405,110,cancel=True)
    assert js("return bar().firstChild.textContent==='4 selected'")
    drag(590,390,405,110,shift=True)
    assert js("return bar().firstChild.textContent==='5 selected'")
    drag(445,140,445,140,shift=True)
    assert js("return bar().firstChild.textContent==='4 selected'")
    js("act('Pin')")
    assert js("return tabs.every((t,i)=>m.isPinned(t)===(i!==2))")
    wait(js,"q('.qa-tip:popover-open') && tabs.filter(m.isPinned).every(t=>m.cardGroups.hidden(t))")
    js("""q('.qa-tip button:first-child').click();
      for(const t of tabs.filter(m.isPinned))m.cardGroups.setPinVisible(t,true)""")
    wait(js,"tabs.every(t=>!m.cardGroups.hidden(t))")
    js("act('Move');[...q('#selection-flow').querySelectorAll('button')].find(b=>b.textContent==='Test flow').click()")
    time.sleep(.3)
    assert js("return dest.tabs.length===2 && m.noteBoxes().every(n=>n.flow===dest.id)")
    assert js("return pos().length===5 && m.camera().zoom===.25")
    js("act('Lock')")
    assert js("return m.board().filter(b=>b.locked).length===2")
    locked=js("return pos()")
    drag(140,260,160,275)
    assert js("return pos()")==locked[:3]+[[a+80,b+60] for a,b in locked[3:]]
    js("act('Undo');act('Unlock');act('Align top')")
    assert js("return m.noteBoxes().every(n=>n.y===400)")
    time.sleep(.25)
    assert js("""const top=q('.map-tile').getBoundingClientRect().top;
        return [...document.querySelectorAll('.canvas-note')].every(n=>Math.abs(n.getBoundingClientRect().top-top)<.5)""")
    js("act('Undo');act('Fit')")
    time.sleep(.3)
    assert js("return m.camera().zoom>.25")
    js("act('Clear')")
    assert js("return bar().hidden")
    print("PASS rectangle, mixed move, undo, Escape, reverse Shift, pin, flow, lock, align, fit, clear")
    js("m.restoreCamera({x:0,y:0,zoom:.25})")
    time.sleep(.4)
    drag(60,60,375,330)
    js("act('Delete')")
    wait(js,"q('#sync-review[open]')")
    js("q('#sync-review footer button').click()")
    wait(js,"!q('#sync-review')")
    assert js("return pos().length===5")
    js("act('Delete');q('#sync-review .primary').click()")
    wait(js,"m.board().length===1 && !m.noteBoxes().length")
    js("document.querySelectorAll('.kivo-undo-action').forEach(b=>b.click())")
    wait(js,"m.board().length===3 && m.noteBoxes().length===2")
    print("PASS mixed Delete, cancel and undo")
