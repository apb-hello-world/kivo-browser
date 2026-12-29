"""Native files and flow shortcuts in a temporary workspace."""
import json, tempfile, time
from pathlib import Path
from storage_test import demo, browser, run, wait
demo.PREFS+='user_pref("cardbrowser.firstFlight.v1",true);\n'
with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    path=Path(tmp)/"local demo.html"
    path.write_text("<title>Local demo</title><p>Hello</p>")
    with browser(Path(tmp)/"profile") as js:
        time.sleep(.6)
        js("""window.q=s=>document.querySelector(s);
          window.flowQA=m.make("Test flow");m.flows.push(flowQA);
          m.save();m.restoreCamera({zoom:.25,x:0,y:0})""")
        wait(js,"q('.map-tile')")
        for opened in [True,False,True]:
            if opened:
                js("q('#kivo-menu-button').click()")
                wait(js,"q('#flow-dock:popover-open #quick-flows')?.clientWidth")
            x,y=js("""const r=q('#quick-flows').getBoundingClientRect();
                return r.width?[r.x+r.width/2,r.y+r.height/2]:[12,12]""")
            js.call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",parameters={"pointerType":"mouse"},
                actions=[dict(type="pointerMove",x=round(x),y=round(y)),dict(type="pointerDown",button=0),dict(type="pointerUp",button=0)])])
            wait(js,("!!" if opened else "!")+"q('#quick-flow-menu:popover-open')")
            assert js("return q('#quick-flows').getAttribute('aria-expanded')")==str(opened).lower()
        wait(js,"q('#quick-flow-menu input')")
        js("""const input=q('#quick-flow-menu input');input.value='TEST FLOW';input.oninput();
          q('.quick-list div:not([hidden]) button:nth-child(2)').click()""")
        wait(js,"q('#note-editor[open]') && m.noteBoxes().some(n=>n.flow===flowQA.id)")
        js("q('#note-editor').close();m.restoreCamera({zoom:.25,x:0,y:0})")
        time.sleep(.4)
        if js("return Services.appinfo.OS==='Darwin'"):
            assert js("""return !q('.map-tile').dispatchEvent(new window.MouseEvent('contextmenu',
                {bubbles:true,altKey:true,ctrlKey:true,cancelable:true})) &&
                !q('#quick-flow-menu:popover-open') && !q('#canvas-menu:popover-open')""")
        js("""q('.map-tile').dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true,altKey:true,button:2,cancelable:true,clientX:500,clientY:300}))""")
        wait(js,"q('#quick-flow-menu:popover-open')")
        js("[...document.querySelectorAll('.quick-go')].find(n=>n.title==='Test flow').click()")
        wait(js,"!q('#quick-flow-menu:popover-open')")
        print('PASS flow picker, targeted note and Alt right-click')
        js("""const native=Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
          native.initWithPath("""+json.dumps(str(path))+""");
          window.transferQA=new window.DataTransfer();
          transferQA.mozSetDataAt("application/x-moz-file",native,0);
          window.fileQA=transferQA.files[0]""")
        for kind in ("cancel","web","file","note"):
            js("""window.dropQA=null;const file="""+("new window.File(['Hello world'],'Draft.md')" if kind=="note" else "fileQA")+""";
              m.files.dropped([file],{x:180,y:1200}).then(()=>window.dropQA='ok',e=>window.dropQA=String(e)+e.stack)""")
            wait(js,"q('.file-choice[open]')||window.dropQA")
            assert js("return !!q('.file-choice[open]')"),(kind,js("return [window.dropQA,fileQA.name,!!fileQA.mozFullPath]"))
            js("q('.file-choice "+(".cancel" if kind=="cancel" else "[data-kind="+kind+"]")+"').click()")
            wait(js,"window.dropQA")
            assert js("return dropQA")=="ok",js("return dropQA")
            if kind=="cancel":
                assert not js("return m.noteBoxes().some(n=>n.asset)")
            if kind=="web":
                wait(js,"m.board().some(b=>b.t.linkedBrowser.contentTitle==='Local demo')")
                assert not js("return m.noteBoxes().some(n=>n.asset)")
            if kind=="file":
                wait(js,"m.noteBoxes().some(n=>n.asset?.name==='local demo.html')")
            if kind=="note":
                wait(js,"m.noteBoxes().some(n=>n.title==='Draft'&&n.body==='Hello world')")
        print('PASS native HTML as local web card or managed file, cancel and Markdown import')

        svg='<svg xmlns="http://www.w3.org/2000/svg" width="600" height="340" viewBox="0 0 600 340"><rect width="600" height="340" fill="red"/></svg>'
        assert run(js,"""window.svgQA="""+json.dumps(svg)+""";
            const [n]=await m.files.add([new window.File([svgQA],"Artwork.SVG")]);
            window.art=n;return await m.files.preview(n.asset)""")
        wait(js,"""q('.canvas-file img[alt="Artwork.SVG"]')?.naturalWidth===600""")
        assert js("""const img=q('.canvas-file img[alt="Artwork.SVG"]');
            const c=document.createElement('canvas'),ctx=c.getContext('2d');
            ctx.drawImage(img,0,0);
            return !img.hidden && img.src.startsWith('blob:') && img.closest('article').dataset.kind==='image' &&
              ctx.getImageData(12,12,1,1).data.join(',')==='255,0,0,255'""")
        assert run(js,"return new TextDecoder().decode(await m.files.read(art.asset))===svgQA")
        js("m.files.open(art)")
        wait(js,"q('.file-dialog section img')?.naturalHeight===340")
        js("q('.file-dialog').close()")
        print("PASS SVG artwork on canvas, original bytes and full preview")

        js("q('#note-editor[open] .note-done')?.click()")
        wait(js,"!q('#note-editor[open]')")
        for zoom,draggable in [(.42,True),(.55,False)]:
            js("window.dragQA=m.noteBoxes().find(n=>n.title==='Draft');m.restoreCamera({zoom:"+str(zoom)+",x:dragQA.x-150,y:dragQA.y-150})")
            time.sleep(.4)
            x,y,origin=js("""const el=[...document.querySelectorAll('.canvas-note')].find(f=>f.note===dragQA);
                const r=el.querySelector('.note-markdown').getBoundingClientRect();
                return [r.x+r.width/2,r.y+r.height/2,dragQA.x]""")
            js.call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",parameters={"pointerType":"mouse"},
                actions=[dict(type="pointerMove",x=round(x),y=round(y)),dict(type="pointerDown",button=0),
                    dict(type="pointerMove",x=round(x)+60,y=round(y),duration=150),dict(type="pointerUp",button=0)])])
            time.sleep(.25)
            delta=js("return dragQA.x")-origin
            assert (delta>50 if draggable else delta==0),(zoom,delta,x,y)
        print("PASS note body moves in overview and stays interactive when readable")
