"""Exercise Gecko selection and native text commands in a disposable note."""
import tempfile,time
from pathlib import Path
from storage_test import demo,browser,wait
demo.SITES=['about:blank']
demo.PREFS+='user_pref("cardbrowser.firstFlight.v1",true);\n'
with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp,browser(Path(tmp)/"profile") as js:
    time.sleep(.4)
    js("""m.closeOverview();window.q=s=>document.querySelector(s);
        m.newNote();q('#note-editor').close();""")
    time.sleep(.3)
    js(r"""window.n=m.noteBoxes()[0];Object.assign(n,{x:0,y:0,w:720,h:580,body:"Top untouched paragraph\nSecond paragraph text\nThird paragraph text\nFourth paragraph\nFifth paragraph\nBottom untouched paragraph\n**Last** item"});
        m.canvasItems.bodyChanged(n);
        m.restoreCamera({x:-50,y:-60,zoom:.85})""")
    wait(js, "q('.canvas-note .note-markdown strong') && m.camera().zoom===.85")
    time.sleep(.3)
    def mouse(*events):
        js.call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",parameters={"pointerType":"mouse"},actions=list(events))])
    js("window.root=q('.canvas-note .note-markdown')")
    x,ys=js("""const ps=[...root.querySelectorAll('p')].map(p=>p.getBoundingClientRect());return [Math.round(ps[0].x+35),ps.map(r=>Math.round(r.y+8))]""")
    def move(y):return dict(type='pointerMove',x=x,y=y,duration=0)
    mouse(move(ys[4]),dict(type="pointerDown",button=0))
    samples=[]
    for y in range(ys[4]-4,ys[1]-1,-2):
        mouse(move(y))
        r=js("""const s=window.getSelection();return [s.toString().length,s.toString().includes("untouched"),s.focusNode?.nodeName,s.rangeCount]""")
        samples.append(r)
    mouse(dict(type="pointerUp",button=0))
    lengths=[r[0] for r in samples]
    assert lengths==sorted(lengths) and lengths[-1]>30 and all(not r[1] and r[3]<=1 for r in samples),samples
    print("PASS upward drag across paragraph gaps")
    assert js("""return Cc['@mozilla.org/gfx/info;1'].getService(Ci.nsIGfxInfo).isHeadless""")
    js("""window.original=n.body;
        window.sel=window.getSelection();
        window.selectText=(selector,end)=>{
          const node=q('.canvas-note .note-markdown '+selector).firstChild;
          sel.setBaseAndExtent(node,0,node,end);
        };
        window.showMenu=()=>q('.canvas-note .note-markdown').dispatchEvent(
          new MouseEvent('contextmenu',{bubbles:true,cancelable:true,screenX:200,screenY:200}));
        window.applyCommand=label=>{
          const menu=q('#note-reader-menu');
          const item=[...menu.querySelectorAll('menuitem')].find(item=>item.label===label);
          if(!item||item.disabled)throw Error('Unavailable command '+label);
          item.doCommand();
          menu.hidePopup();
        };
        selectText('p',3)""")
    def command(label,setup=""):
        js(setup+";showMenu()")
        wait(js,"q('#note-reader-menu')?.state==='open'")
        js(f"applyCommand('{label}')")
        wait(js,"!q('#note-reader-menu')")
    command("Copy")
    command("Paste","selectText('strong',4)")
    wait(js,"n.body===original.replace('**Last**','Top') && !q('.canvas-note .note-markdown strong')")
    command("Cut","selectText('p',3)")
    wait(js,"n.body.startsWith(' untouched') && q('.canvas-note p').textContent.startsWith(' untouched')")
    command("Delete","selectText('p',2)")
    wait(js,"n.body.startsWith('ntouched')")
    js("q('.kivo-undo-action').click()")
    wait(js,"n.body===original && q('.canvas-note .note-markdown strong')")
    command("Select All")
    assert js("return sel.toString().startsWith('Top') && sel.toString().endsWith('Last item')")
    js("selectText('p',3);showMenu()")
    wait(js,"q('#note-reader-menu')?.state==='open'")
    assert js("""n.body='Newer edit';applyCommand('Delete');return n.body==='Newer edit'""")
    print("PASS native copy, paste, cut, delete, undo, select all and stale edit guard")
