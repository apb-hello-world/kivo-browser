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
    # All notes share the chrome document. Drag beyond both ends with other
    # readers present in DOM order but outside the visible canvas.
    js("""window.beforeNote=root.closest('.canvas-note').cloneNode(true);
        beforeNote.querySelector('.note-markdown').textContent='Other private note';
        beforeNote.style.left='6000px';
        window.afterNote=beforeNote.cloneNode(true);
        root.closest('.canvas-note').before(beforeNote);
        root.closest('.canvas-note').after(afterNote)""")
    for start,end,expect in [(ys[5],ys[0]-50,"Top untouched"),(ys[1],ys[0]+489,"Last item")]:
        js("window.getSelection().removeAllRanges()")
        mouse(move(start),dict(type="pointerDown",button=0),move(end),dict(type="pointerUp",button=0))
        wait(js,f"window.getSelection().toString().includes('{expect}')")
        assert js("""const s=window.getSelection();
            return !s.toString().includes('Other private note') && root.contains(s.focusNode)""")
    def shortcut(key):
        modifier="\ue03d" if js("return Services.appinfo.OS==='Darwin'") else "\ue009"
        js.call("WebDriver:PerformActions",actions=[dict(type="key",id="kbd",actions=[
            dict(type="key"+k,value=v) for k,v in [("Down",modifier),("Down",key),("Up",key),("Up",modifier)]])])
    shortcut("a")
    assert js("""const s=window.getSelection();
        return s.toString().startsWith('Top untouched') && s.toString().endsWith('Last item')
          && root.contains(s.getRangeAt(0).commonAncestorContainer)""")
    assert js("""return Cc['@mozilla.org/gfx/info;1'].getService(Ci.nsIGfxInfo).isHeadless""")
    shortcut("c")
    assert js("""const tr=Cc["@mozilla.org/widget/transferable;1"].createInstance(Ci.nsITransferable);
        tr.init(null); tr.addDataFlavor("text/plain");
        Services.clipboard.getData(tr,Ci.nsIClipboard.kGlobalClipboard,window.browsingContext.currentWindowContext);
        const data={};tr.getTransferData("text/plain",data);
        const text=data.value.QueryInterface(Ci.nsISupportsString).data.trim();
        return text.startsWith("Top untouched") && text.endsWith("Last item") && !text.includes("Other private note")""")
    js("beforeNote.remove();afterNote.remove()")
    print("PASS selection and clipboard stay in one note across both boundaries and Select All")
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
    js("q('.canvas-note header button[aria-label^=\"Move to flow\"]').click()")
    wait(js,"q('#item-destination[open] button:enabled')")
    js("q('#item-destination button:enabled').click()")
    wait(js,"n.flow===m.flows[0].id")
    print("PASS move a note from its visible header")
    js("""window.linkFromMenu=()=>m.noteCommands(n).find(([label])=>label.startsWith('Link to note'))[1]();
       window.other=m.newNote(null,null,null,{floating:true});
       other.title='Reference fixture';
       window.originalBody=n.body;
       linkFromMenu()""")
    wait(js,"q('#note-editor[open] .note-suggestions:not([hidden]) button')")
    js("q('#note-editor').close()")
    wait(js,"!q('#note-editor[open]')")
    assert js("return n.body===originalBody")
    for kind in ("Note", "Card"):
        js("linkFromMenu()")
        wait(js,"q('#note-editor[open] .note-suggestions:not([hidden]) button')")
        js(f"""[...document.querySelectorAll('.note-suggestions button')].find(
            b=>b.querySelector('small').textContent.startsWith('{kind}')).click();
            q('#note-editor').close()""")
        wait(js,f"n.body.includes('(kivo:{kind.lower()}:')")
    assert js("return n.body.startsWith(originalBody+'\\n') && m.canvasItems.links(n).size===2")
    wait(js,"document.querySelectorAll('#connection-lines .note-reference').length===2")
    print("PASS note menu links to notes and cards without changing text on cancel")
