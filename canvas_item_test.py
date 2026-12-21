"""Canvas zoom and note editing, in a disposable browser profile."""
from storage_test import demo, browser, wait, run
from pathlib import Path
import sys, tempfile, time

if sys.platform=="darwin":
    demo.EXE=demo.ROOT/"Kivo.app/Contents/MacOS/Kivo"
demo.SITES=["about:blank"]
demo.PREFS+='user_pref("cardbrowser.firstFlight.v1",true);\n'
with tempfile.TemporaryDirectory(dir=demo.ROOT) as t, browser(Path(t)/"profile") as js:
    time.sleep(.6)
    js("""m.newNote();
      window.q=s=>document.querySelector(s);
      window.turn=(el,dy,altKey=true,ctrlKey=false)=>{
        const rect=el.getBoundingClientRect();
        return !el.dispatchEvent(new WheelEvent("wheel",{bubbles:true,cancelable:true,
          clientX:rect.x+50,clientY:rect.y+50,deltaMode:ctrlKey?0:1,deltaY:dy,altKey,ctrlKey}));
      };""")
    wait(js,'q("#note-editor[open]")')
    js("""q('#note-editor header input').value='Sample';
          const src=q('#note-editor textarea');src.value='Hello';src.dispatchEvent(new Event('input'));
          q('#note-editor .note-tool').click();q('[data-icon="star"]').click();
          q('.note-size').click();""")
    assert js("""const el=q('#note-editor');return el.offsetWidth===innerWidth && el.offsetHeight===innerHeight
        && !turn(el.querySelector('textarea'),5) && el.hasAttribute('data-full')""")
    js("q('.note-size').click();q('.note-done').click()")
    time.sleep(.4)
    js("""window.item=()=>q('.canvas-note'); window.bounds=()=>{const {x,y,w,h}=item().note;return [x,y,w,h]};
        window.before=bounds();""")
    assert js("return item().note.icon==='star' && item().note.body==='Hello' && !!item().querySelector('header svg')")
    assert js("return !turn(item().querySelector('.note-markdown'),1,false)")
    for full in (False,True):
        assert js("return turn(item(),-3)")
        time.sleep(.3)
        state=js("""const r=item().getBoundingClientRect(),d=gBrowser.tabpanels.getBoundingClientRect();
          return [!!q('#note-editor[open]'),r.x-d.x,r.y-d.y,r.width,r.height,d.width,d.height,item().hasAttribute('data-full')]""")
        print("focus",state)
        inset=0 if full else js("return Math.floor(m.gap/2)")
        assert not state[0] and abs(state[1]-inset)<1 and abs(state[2]-inset)<1 and state[-1]==full
        if full:assert state[3:5]==state[5:7]
    x,y=js("""const edit=item().querySelector('header > button'),r=edit.getBoundingClientRect();
      const toggle=item().querySelector('.view-switch');
      if(!toggle || r.right>toggle.getBoundingClientRect().left || toggle.firstChild.getAttribute('aria-pressed')!=='true')
        throw Error('Note controls overlap or wrong view');
      return [Math.round(r.left+r.width/2),Math.round(r.top+r.height/2)]""")
    def pointer(*steps):
        js.call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",parameters={"pointerType":"mouse"},actions=list(steps))])
    pointer(dict(type="pointerMove",x=x,y=y,duration=0),dict(type="pointerDown",button=0),dict(type="pointerUp",button=0))
    wait(js,'q("#note-editor[open]")')
    js("q('.note-done').click()")
    time.sleep(.25)
    js("turn(item(),3)")
    time.sleep(.25)
    assert js("return !item().hasAttribute('data-full') && JSON.stringify(before)===JSON.stringify(bounds())")
    js("m.restoreCamera({zoom:.25,x:item().note.x-100,y:item().note.y-100})")
    time.sleep(.25)
    assert js("return turn(item(),-1,false) && m.camera().zoom>.25")
    assert js("return turn(gBrowser.tabpanels,1,false) && m.camera().zoom<.26")
    assert js("return !turn(gBrowser.selectedBrowser,2,false,true)")
    if sys.platform=="darwin":
        assert js("return turn(item(),-10,false,true) && m.camera().zoom>.26")
    js("item().querySelector('header button').click()")
    wait(js,'q("#note-editor[open]")')
    assert js("""return q('#note-editor textarea').value==='Hello' && q('[data-icon="star"]').getAttribute('aria-pressed')==='true'""")
    js("q('.note-done').click()")
    time.sleep(.25)
    run(js,"""const [file]=await m.files.add([new window.File(['Hello'],'Hello.txt')],null);
      m.jumpNote(file);return true""")
    wait(js,"q('.canvas-file')")
    for full in (False,True):
        assert js("return turn(q('.canvas-file'),-3)")
        time.sleep(.25)
        assert js("return !q('.file-dialog[open]') && q('.canvas-file').hasAttribute('data-full')") == full
    assert js("return !q('.file-dialog[open]')")
    js("q('.canvas-file .view-switch button:last-child').click()")
    wait(js,"m.camera().zoom===.35 && !q('.canvas-file[data-full]')")
    for z in (.17,.25,.35,.6,1):
        js("m.restoreCamera({x:-500,y:-500,zoom:%s})"%z)
        time.sleep(.18)
        metrics=js("""const n=item(),c=getComputedStyle(n),g=n.querySelector('[data-side="se"]');
            const a=getComputedStyle(g,'::after');
            return [parseFloat(c.borderBottomRightRadius),parseFloat(c.borderRightWidth),
              parseFloat(a.borderBottomRightRadius),parseFloat(getComputedStyle(g).width),parseFloat(a.width),
              c.borderRightColor,n.hasAttribute('data-current')]""")
        radius,stroke,arc,box,width,color,active=metrics
        assert not active and color!='rgb(67, 83, 110)',metrics
        assert abs(radius-stroke-(box-width)/2-arc)<.15 and arc>0,metrics
    print("PASS inactive note tint and concentric resize handle at five zoom levels")
    js("m.restoreCamera({x:-500,y:-500,zoom:.25})")
    time.sleep(.4)
    x,y=js("const r=gBrowser.tabpanels.getBoundingClientRect();return [Math.round(r.x+45),Math.round(r.y+60)]")
    def alt(kind):
        js.call("WebDriver:PerformActions",actions=[dict(type="key",id="kbd",actions=[dict(type=kind,value=chr(0xe00a))])])
    alt("keyDown")
    pointer(dict(type="pointerMove",x=x,y=y,duration=0),dict(type="pointerDown",button=0))
    for dx,dy in [(58,60),(212,173),(93,192)]:
        pointer(dict(type="pointerMove",x=x+dx,y=y+dy,duration=130))
        time.sleep(.1)
        assert js("""const d=gBrowser.tabpanels,s=d.parentNode,clip=q('.canvas-grid-clip'),grid=clip.firstChild;
          const v=s.getBoundingClientRect(),r=grid.getBoundingClientRect(),cam=m.camera();
          const phase=(n,offset)=>Math.abs((Math.round(-n*cam.zoom)-offset)%20)<.1;
          return s.hasAttribute('panning') && !clip.hidden && getComputedStyle(grid).backgroundImage.includes('radial-gradient')
            && r.left<=v.left && r.right>=v.right && r.top<=v.top && r.bottom>=v.bottom
            && phase(cam.x,r.x-v.x) && phase(cam.y,r.y-v.y)""")
    pointer(dict(type="pointerUp",button=0))
    alt("keyUp")
    print("PASS full note Edit click, file Canvas toggle and grid coverage during pan")
    print("PASS file card alignment and fit")
    print("PASS note editor, icon, align, fit, restore, thumbnail zoom and live page routing")
