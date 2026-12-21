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
        assert not state[0] and abs(state[1])<1 and abs(state[2])<1 and state[-1]==full
        if full:assert state[3:5]==state[5:7]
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
    print("PASS file card alignment and fit")
    print("PASS note editor, icon, align, fit, restore, thumbnail zoom and live page routing")
