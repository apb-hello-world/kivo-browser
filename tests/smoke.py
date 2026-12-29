import base64, json, socket, time, tempfile, sys
from pathlib import Path
from demo import ROOT, launch
desktop="--desktop" in sys.argv
if "--startup" not in sys.argv:
    import demo
    demo.PREFS+='user_pref("cardbrowser.startup", "all");\n' 
    if set(sys.argv).intersection({'--pins','--groups','--polish','--peek'}):
        demo.PREFS+='user_pref("cardbrowser.navigation.behavior", "Always open");\n'

def test(profile, process, restore=False):
    port = profile / "MarionetteActivePort"
    for _ in range(200):
        if port.exists() and port.stat().st_size: break
        if process.poll() is not None: raise RuntimeError(process.returncode)
        time.sleep(.1)
    sock = socket.create_connection(("127.0.0.1",int(port.read_text().strip())),30)
    f = sock.makefile("rb")
    def recv():
        size = b""
        while (b := f.read(1)) != b":":
            if not b: raise EOFError
            size += b
        return json.loads(f.read(int(size)))
    print(recv())
    def call(name,**params):
        payload = json.dumps([0,1,name,params]).encode()
        sock.sendall(str(len(payload)).encode()+b":"+payload)
        _,_,err,result = recv()
        if err: raise RuntimeError(err)
        return result
    call("WebDriver:NewSession",capabilities={"alwaysMatch":{}})
    call("WebDriver:SetWindowRect",width=1707 if "--burst" in sys.argv else 1440,height=1330 if "--burst" in sys.argv else 960)
    call("Marionette:SetContext",value="chrome")
    def js(script):
        return call("WebDriver:ExecuteScript",script=script,args=[],newSandbox=True)["value"]
    def press(key):
        value = {"F4":"\ue034","F8":"\ue038","Enter":"\ue007","Escape":"\ue00c","ArrowDown":"\ue015","ArrowRight":"\ue014"}.get(key,key)
        call("WebDriver:PerformActions",actions=[dict(type="key",id="keyboard",actions=[
            dict(type=t,value=value) for t in ("keyDown","keyUp")])])
    def state():
        return js("""return [window.gBrowser.visibleTabs.length,window.gBrowser.visibleTabs.indexOf(window.gBrowser.selectedTab),
            document.querySelector('#fly')?.getAttribute('aria-activedescendant'),
            document.querySelectorAll('#fly canvas').length,document.activeElement.id]""")
    time.sleep(7)
    def flows():
        return js("return window.CardFlows.rows().map(r=>[r.flow.name,r.tabs.map(t=>window.gBrowser.visibleTabs.indexOf(t))])")
    if "--startup" in sys.argv:
        state=js("""const m=window.CardFlows,t=window.gBrowser.selectedTab;
          return [m.ready,window.gBrowser.tabs.length,Array.from(window.gBrowser.tabs).filter(p=>p.hasAttribute('pending')).length,t.hasAttribute('pending'),m.workspacePins().length]""")
        print("startup",restore,state,js("return Services.prefs.getCharPref('cardbrowser.startup','active')"))
        if restore:
            print("pin status",js("""const p=window.CardFlows.workspacePins()[0];return [p.hasAttribute('pending'),!!p.linkedPanel,ChromeUtils.importESModule('moz-src:///browser/components/sessionstore/SessionStore.sys.mjs').SessionStore.getCustomTabValue(p,'cardbrowser-asleep')]"""))
        assert state[:4]==[True,12,[0,11,10,0][restore],False]
        if restore==0:
            js("""const m=window.CardFlows;m.togglePin(Array.from(window.gBrowser.tabs).find(p=>p!==window.gBrowser.selectedTab));
              Services.prefs.setBoolPref("browser.sessionstore.restore_on_demand",false)""")
        elif restore==1:
            js("""const m=window.CardFlows;m.togglePageSleep(m.workspacePins()[0]);
              document.querySelector('#session-startup [value=previous]').click()""")
        elif restore==2:
            js("""document.querySelector('#session-startup [value=all]').click()""")
        time.sleep(2)
        if restore:
            print("after",js("""const p=window.CardFlows.workspacePins()[0];return [p.hasAttribute('pending'),!!p.linkedPanel,ChromeUtils.importESModule('moz-src:///browser/components/sessionstore/SessionStore.sys.mjs').SessionStore.getCustomTabValue(p,'cardbrowser-asleep'),Services.prefs.getCharPref('cardbrowser.startup','active')]"""))
        call("Marionette:Quit",flags=["eForceQuit"])
        return
    if "--settings" in sys.argv:
        def run(code):
            return js("const m=window.CardFlows,b=window.gBrowser,t=b.selectedTab,d=document,q=s=>d.querySelector(s),box=q('#card-options');"+code)
        def chord(*keys):
            call("WebDriver:PerformActions",actions=[dict(type="key",id="keyboard",actions=[
                dict(type=k,value=v) for k,vs in [("keyDown",keys),("keyUp",keys[::-1])] for v in vs])])
            time.sleep(.35)
        def bind(id,*keys):
            run("q('[data-binding=%s]').click()"%id)
            chord(*keys)
            print(id,run("return [m.keyLabel('%s'),q('.key-status').textContent]"%id))
        def shot(name):
            (ROOT/("settings-"+name+".png")).write_bytes(base64.b64decode(call("WebDriver:TakeScreenshot",full=False)["value"]))
        ctrl,alt,shift="\ue009","\ue00a","\ue008"
        view="return [m.gap,m.keyLabel('fly'),m.keyLabel('fit'),t.linkedBrowser.clientWidth,t.linkedBrowser.clientHeight]"
        if "--notes" in sys.argv or "--canvas-depth" in sys.argv or "--page-close" in sys.argv or "--peek" in sys.argv or "--dock" in sys.argv or "--navigation" in sys.argv or "--free" in sys.argv or "--links" in sys.argv:
            def point(sel):
                x,y=run("const r=q("+json.dumps(sel)+").getBoundingClientRect();return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)]")
                return dict(type="pointerMove",duration=120,x=x,y=y,origin="viewport")
            def pointer(*steps):
                call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",parameters={"pointerType":"mouse"},actions=list(steps))])
                time.sleep(.2)
            def click(sel):
                run("q("+json.dumps(sel)+").click()")
                time.sleep(.18)
            down=dict(type="pointerDown",button=0)
            up=dict(type="pointerUp",button=0)
            if "--notes" in sys.argv:
                def write(sel,value):
                    run("const x=q("+json.dumps(sel)+");x.focus();x.value="+json.dumps(value)+";x.dispatchEvent(new window.Event('input'))")
                def done():
                    click("#note-editor .note-done")
                    time.sleep(.35)
                if restore:
                    print("restore",run("return m.noteBoxes().map(n=>[n.title,n.x,n.y])"))
                    assert run("return m.noteBoxes().length===2 && m.notesFor(t).length===1 && b.tabs.length===12")
                    assert json.loads((profile/"notes.json").read_text())==run("return m.noteBoxes()")
                    run("m.jumpNote(m.noteBoxes()[0])")
                    time.sleep(.3)
                    assert run("return q('.canvas-note .note-backlinks button').textContent==='Experiment'")
                    assert run("return q('.canvas-note .task input').checked")
                    run("m.restoreCamera({x:-1000,y:-20,zoom:.85})")
                    time.sleep(.55)
                    assert run("return [...d.querySelectorAll('#connection-lines .note-reference')].some(p=>p.getAttribute('d').split('Q').length>=7)")
                    print("PASS notes, checkboxes, manual bend and backlinks restored")
                else:
                    run("m.restoreCamera({x:-500,y:-500,zoom:.55})")
                    time.sleep(.55)
                    pointer(dict(type="pointerMove",duration=80,x=150,y=200,origin="viewport"),dict(type="pointerDown",button=2),dict(type="pointerUp",button=2))
                    click("#canvas-menu .new-note")
                    write("#note-editor input","Ideas")
                    write("#note-editor textarea","/task")
                    press("Enter")
                    assert run("return q('#note-editor textarea').value")=="- [ ] "
                    write("#note-editor textarea","- [x] First")
                    press("Enter")
                    assert run("return q('#note-editor textarea').value")=="- [x] First\n- [ ] "
                    press("Enter")
                    assert run("return q('#note-editor textarea').value")=="- [x] First\n"
                    print("PASS continue task, reset checkbox and exit")
                    click("#note-editor .task input")
                    assert run("return q('#note-editor textarea').value")=="- [ ] First\n"
                    print("PASS preview checkbox updates source")

                    write("#note-editor textarea","# Early draft\n- [ ] First\n- Second\n<img src=x onerror=alert(1)>")
                    assert run("return q('#note-editor h1').textContent==='Early draft' && !q('#note-editor img')")
                    done()
                    assert run("return m.noteBoxes().length===1 && q('.canvas-note')")
                    click(".canvas-note .task input")
                    assert run("return m.noteBoxes()[0].body.includes('[x] First')")
                    print("PASS canvas task and safe Markdown")
                    run("m.newNote(null,t)")
                    write("#note-editor input","Experiment")
                    write("#note-editor textarea",run("return q('#note-editor textarea').value")+"/hea")
                    press("Enter")
                    assert run("return q('#note-editor textarea').value.endsWith('# ')")
                    write("#note-editor textarea",run("return q('#note-editor textarea').value")+"Next steps\n@Ide")
                    press("Enter")
                    assert run("return q('#note-editor .note-markdown button:last-of-type') && m.notesFor(t).length===1")
                    shot("notes-editor")
                    done()
                    assert run("return q('.canvas-note .note-backlinks button').textContent==='Experiment'")
                    click(".canvas-note[data-current] .note-markdown p:last-child button")
                    assert run("return q('.canvas-note[data-current]').note.title==='Ideas'")
                    click(".canvas-note[data-current] header button")
                    write("#note-editor input","Design")
                    done()
                    assert run("return q('.canvas-note:last-child .note-markdown p:last-child button').textContent==='Design'")
                    print("PASS slash, mentions, card reference, backlink and rename")
                    def context(sel):
                        pointer(point(sel),dict(type="pointerDown",button=2),dict(type="pointerUp",button=2))
                        assert run("return q('#canvas-menu:popover-open button').textContent==='Edit note'")
                        press("Escape")
                    context(".canvas-note[data-current] header")
                    run("m.restoreCamera({x:-500,y:-500,zoom:.13})")
                    time.sleep(.55)
                    print("paths",run("return d.querySelectorAll('#connection-lines .note-reference').length"))
                    assert run("return d.querySelectorAll('#connection-lines .note-reference').length===2")
                    assert run("return [...d.querySelectorAll('.canvas-note')].every(n=>parseFloat(window.getComputedStyle(n).borderTopWidth)*m.camera().zoom>=.99)")
                    shot("notes-small")
                    context(".canvas-note[data-current]")
                    for zoom in (.05,.25,.5,.75,1):
                        run("m.restoreCamera({x:-300,y:-300,zoom:%s})"%zoom)
                        time.sleep(.35)
                        assert run("return [...d.querySelectorAll('.canvas-note')].every(n=>['Top','Right','Bottom','Left'].every(side=>parseFloat(window.getComputedStyle(n)['border'+side+'Width'])*m.camera().zoom>=.99))")
                    print("PASS all border widths at 5, 25, 50, 75 and 100 percent")
                    run("m.jumpNote(m.noteBoxes()[0])")
                    time.sleep(.55)
                    print("PASS note menu, scaled borders and both reference types")
                    assert run("return d.querySelectorAll('#connection-lines .note-reference').length===2")
                    run("m.jumpNote(m.noteBoxes()[1])")
                    time.sleep(.55)
                    assert run("return d.querySelectorAll('#connection-lines .note-reference').length===2 && m.camera().y>m.board()[0].h")
                    print("PASS offscreen card connection")
                    run("const [a,c]=m.noteBoxes();Object.assign(a,{x:-750,y:20});Object.assign(c,{x:-690,y:680,w:270});m.restoreCamera({x:-1000,y:-20,zoom:.85})")
                    time.sleep(.55)
                    assert run("return [...d.querySelectorAll('#connection-lines .note-reference')].some(p=>p.getBBox().width<.1 && p.getBBox().height>300)"),run("return [...d.querySelectorAll('#connection-lines .note-reference')].map(p=>p.getAttribute('d'))")
                    print("PASS straight connection for offset notes of unequal widths")
                    run("const [a,c]=m.noteBoxes();Object.assign(a,{x:-750,y:20});Object.assign(c,{x:-750,y:680,w:416});m.restoreCamera({x:-1000,y:-20,zoom:.85})")
                    time.sleep(.55)

                    x,y=run("const a=q('.canvas-note').getBoundingClientRect();return [Math.round(a.x+a.width/2),Math.round(a.bottom+100)]")
                    start=dict(type="pointerMove",duration=150,x=x,y=y,origin="viewport")
                    pointer(start|dict(y=y-88),down,start|dict(x=x+62,y=y-88,duration=220))
                    assert run("return !!q('#connection-lines path.note-reference[d*=Q]')")
                    press("Escape")
                    pointer(up)
                    assert run("return !q('#connection-lines path.note-reference[d*=Q]')")
                    print("PASS endpoint drag and Escape")
                    pointer(start)
                    print("handle",x,y,run("return [b.tabpanels.getAttribute('data-bend'),d.elementFromPoint(%d,%d).id,[...d.querySelectorAll('#connection-lines path')].map(p=>p.getAttribute('d'))]"%(x,y)))
                    assert run("return b.tabpanels.getAttribute('data-bend')==='vertical'")
                    pointer(down,start|dict(x=x+260,duration=300),up)
                    assert run("return !!q('#connection-lines path.note-reference[d*=Q]')")
                    print("PASS draggable line")
                    def handle(px,py,kind):
                        p=start|dict(x=px,y=py)
                        pointer(p)
                        actual=run("return b.tabpanels.getAttribute('data-bend')")
                        assert actual==kind,(kind,actual,px,py,run("return [...d.querySelectorAll('#connection-lines .note-reference')].map(p=>p.getAttribute('d'))"))
                        return p
                    cy=run("const a=q('.canvas-note').getBoundingClientRect();return Math.round(a.y+a.height/2)")
                    p=handle(x+220,cy,"horizontal")
                    pointer(down,p|dict(y=cy+55,duration=250),up)
                    handle(x+221,cy+55,"horizontal")
                    p=handle(x+255,cy+60,"corner")
                    pointer(down,p|dict(x=x+315,y=cy+95,duration=250),up)
                    handle(x+316,cy+95,"corner")
                    handle(x+320,y,"vertical")
                    handle(x+220,cy+90,"horizontal")
                    print("PASS independent horizontal, vertical, corner and port adjustments")
                    def add_detour():
                        handle(x+220,cy+90,"horizontal")
                        call("WebDriver:PerformActions",actions=[dict(type="key",id="keyboard",actions=[dict(type="keyDown",value=shift)])])
                        pointer(down,start|dict(x=x+220,y=cy+145,duration=200),up)
                        call("WebDriver:PerformActions",actions=[dict(type="key",id="keyboard",actions=[dict(type="keyUp",value=shift)])])
                        assert run("return [...d.querySelectorAll('#connection-lines .note-reference')].some(p=>p.getAttribute('d').split('Q').length>=7)")
                    paths="return [...d.querySelectorAll('#connection-lines .note-reference')].map(p=>p.getAttribute('d'))"
                    original=run(paths)
                    add_detour()
                    p=handle(x+222,cy+145,"horizontal")
                    pointer(down,p|dict(y=cy+165,duration=180))
                    press("\ue017")
                    pointer(up)
                    assert run(paths)==original,(original,run(paths))
                    print("PASS Delete during drag restores only the selected detour")
                    add_detour()
                    p=handle(x+251,cy+140,"corner")
                    pointer(dict(type="pointerDown",button=2),dict(type="pointerUp",button=2))
                    assert run("return q('#canvas-menu:popover-open button').textContent==='Remove bend'")
                    click("#canvas-menu:popover-open button")
                    assert run(paths)==original,(original,run(paths))
                    print("PASS right-click corner removal preserves both attachments and previous bends")
                    add_detour()
                    print("PASS inserted extra bends")
                    run("m.jumpNote(m.noteBoxes()[0])")
                    time.sleep(.55)
                    start=point(".canvas-note[data-current] header")
                    x=run("return m.noteBoxes()[0].x")
                    pointer(start,down,start|dict(x=start["x"]+95,y=start["y"]+64,duration=220),up)
                    assert run("return m.noteBoxes()[0].x")!=x
                    start=point(".canvas-note[data-current] .note-grip")
                    pointer(start,down,start|dict(x=start["x"]+56,y=start["y"]+34,duration=220),up)
                    assert run("return m.noteBoxes()[0].w>416 && m.noteBoxes()[0].h>328")
                    click("#card-settings")
                    click("[aria-controls=settings-sidebar]")
                    click("#nav-behavior [data-value='Always open']")
                    click("#card-options header button")
                    click(".note-tabs button:nth-child(2)")
                    assert run("return d.querySelectorAll('.note-row').length===2")
                    assert run("return [...d.querySelectorAll('.note-jump small')].map(x=>x.textContent)")==["1 backlink","2 links"]
                    click(".note-branch:last-child .note-toggle")
                    assert run("return d.querySelectorAll('.note-destination').length===2")
                    click(".note-destination:last-child")
                    assert run("return q('.canvas-note[data-current]').note.title==='Design'")
                    click(".note-toggle")
                    click(".note-destination")
                    assert run("return q('.canvas-note[data-current]').note.title==='Experiment'")
                    print("PASS sidebar counts, note jump and backlink jump")
                    assert run("""const [first,last]=d.querySelectorAll('.note-branch:last-child .note-destination');
                        const style=(el,pseudo)=>window.getComputedStyle(el,pseudo);
                        return style(first,'::after').borderLeftColor===style(last,'::before').borderLeftColor &&
                            style(first,'::after').borderLeftWidth==='1px' && style(last,'::after').content==='none' &&
                            Math.abs(parseFloat(style(last,'::before').bottom)-last.offsetHeight/2)<1""")
                    shot("notes-tree")
                    click(".note-jump")
                    click(".note-edit")
                    click("#note-editor header button")
                    assert run("return m.noteBoxes().length===1")
                    click(".note-archive summary")
                    assert run("return q('.note-archive summary small').textContent==='1' && q('.note-jump small').textContent==='1 link' && d.querySelectorAll('.note-destination').length===1 && !q('.note-destination').disabled")
                    shot("notes-archive")
                    click(".note-archive button")
                    assert run("return !q('.note-destination:disabled') && !q('.note-archive') && q('.note-branch:last-child small').textContent==='2 links' && d.querySelectorAll('.note-branch:last-child .note-destination').length===2")
                    print("PASS archive hides links, restore brings them back")
                    assert run("return m.noteBoxes().length===2 && b.tabs.length===12")
                    run("m.fitCanvas()")
                    time.sleep(.5)
                    shot("notes-canvas")
                    (profile/"notes.json").write_text(json.dumps(run("return m.noteBoxes()")))
                    print("PASS drag, sidebar, archive and restore")
                call("Marionette:Quit",flags=["eForceQuit"])
                return
            if "--canvas-depth" in sys.argv:
                def zoom_out():
                    run("""b.tabpanels.dispatchEvent(new window.WheelEvent('wheel',{bubbles:true,cancelable:true,
                      altKey:true,deltaY:2000,clientX:420,clientY:380}))""")
                    time.sleep(.6)
                if restore:
                    assert run("return q('#zoom-to-flows').checked && Services.prefs.getBoolPref('cardbrowser.zoomToFlows')")
                    print("PASS zoom preference persisted")
                else:
                    run("""m.organize();const list=m.board();
                      for(const [i,a] of list.entries()){
                        const p=m.coordinates.get(a.t);
                        p.x=i<2?0:i*1700;p.y=i===1?1400:0;
                      }
                      m.sizeCard(t,1100,800);
                      m.restoreCamera({x:-350,y:-350,zoom:1})""")
                    time.sleep(.55)
                    zoom_out()
                    assert run("return m.camera().zoom===.05 && !!q('.map-tile[data-active][data-tiny]') && !q('#fly')")
                    sel=".map-tile[data-active] "
                    pointer(point(sel.strip()))
                    assert run("return !q('.map-caption').hidden && q('.map-caption').textContent.includes(t.label)")
                    shot("deep")
                    start=point(sel+".bottom-grip")
                    pointer(start,down,start|dict(y=start["y"]+28,duration=230))
                    print("resize",run("return [m.board()[0].h,m.board()[1].y,q('.canvas-guides').hidden,q('#canvas-controls span').textContent]"))
                    assert run("""return m.board()[0].h===1400 && !q('.canvas-guides').hidden &&
                      !q('.canvas-guides div:last-child').hidden && q('#canvas-controls span').textContent.includes('px')""")
                    pointer(up)
                    assert run("return q('.canvas-guides').hidden && m.camera().zoom===.05")
                    start=point(sel+".right-grip")
                    pointer(start,down,start|dict(x=start["x"]+10,duration=220),up)
                    assert run("return m.board()[0].w===1300 && m.board()[0].h===1400")
                    print("PASS 5% bottom-to-top snap, guides, dimensions and right resize")
                    zoom_out()
                    assert run("return !q('#fly') && m.camera().zoom===.05")
                    click("#card-settings")
                    shot("general21")
                    pointer(dict(type="pointerMove",duration=100,x=110,y=330,origin="viewport"),down,up)
                    assert run("return box.matches(':popover-open') && box.clientWidth>680")
                    click("[aria-controls=settings-canvas]")
                    shot("canvas21")
                    run("q('[aria-controls=settings-canvas]').focus()")
                    press("ArrowDown")
                    assert run("return !q('#settings-sidebar').hidden")
                    call("WebDriver:SetWindowRect",width=610,height=570)
                    time.sleep(.55)
                    assert run("""return box.matches(':popover-open') && window.getComputedStyle(box.querySelector('nav')).flexDirection==='row' &&
                      box.getBoundingClientRect().bottom<=window.innerHeight""")
                    run("const i=q('#settings-search');i.value='zoom wheel';i.dispatchEvent(new window.Event('input'));i.focus()")
                    press("Enter")
                    shot("narrow21")
                    assert run("return d.activeElement.id==='zoom-to-flows' && !q('#settings-canvas').hidden")
                    press("Escape")
                    assert run("return box.matches(':popover-open') && !q('#settings-search').value")
                    call("WebDriver:SetWindowRect",width=1440,height=960)
                    time.sleep(.55)
                    print("PASS responsive settings, category navigation and search")
                    assert run("return !q('#zoom-to-flows').checked && q('#zoom-to-flows').getClientRects().length>0")
                    press("Escape")
                    assert run("return !box.matches(':popover-open')")
                    run("m.showTour()")
                    time.sleep(.6)
                    tour="const root=q('#kivo-tour > div').shadowRoot,find=s=>root.querySelector(s);"
                    run(tour+"for(let i=0;i<3;i++)find('nav .primary').click()")
                    press("ArrowRight")
                    run(tour+"for(let i=0;i<7;i++)find('[aria-label=\"Zoom in\"]').click()")
                    time.sleep(.5)
                    shot("tour21")
                    print("tour",run(tour+"return [find('h1').textContent,find('.foot').textContent]"))
                    run(tour+"for(let i=0;i<20;i++)find('[aria-label=\"Zoom out\"]').click()")
                    assert run(tour+"return find('.foot').textContent.includes('5%') && !find('.tour-flows').disabled")
                    run(tour+"find('.tour-flows').click()")
                    assert run(tour+"return find('h1').textContent.includes('Organize')")
                    run(tour+"find('.back').click()")
                    press("ArrowRight")
                    run(tour+"for(let i=0;i<7;i++)find('[aria-label=\"Zoom in\"]').click()")
                    chord(ctrl,alt,"s")
                    assert run(tour+"return find('h1').textContent.includes('Organize')")
                    press("Escape")
                    time.sleep(.6)
                    print("PASS outside click, Escape, onboarding button and shortcut")
                    click("#card-settings")
                    click("[aria-controls=settings-canvas]")
                    click("#zoom-to-flows")
                    click("#card-options header button")
                    zoom_out()
                    zoom_out()
                    assert run("return !!q('#fly')")
                    press("Escape")
                    time.sleep(.5)
                    chord(ctrl,alt,"s")
                    assert run("return !!q('#fly')")
                    print("PASS optional wheel transition and explicit Flows shortcut")
                call("Marionette:Quit",flags=["eForceQuit"])
                return
            if "--page-close" in sys.argv:
                if restore:
                    assert run("return b.tabs.length===11")
                else:
                    run("""Services.prefs.setBoolPref('cardbrowser.confirmClose',true);
                      window.first=t;window.second=m.find(t).tabs.find(x=>x!==t);
                      if (!m.isPinned(t)) m.togglePin(t);
                      m.join(window.second,t,'Pair');m.focusCard(t)""")
                    time.sleep(.6)
                    click(".card-strip:not([hidden]) .group-badge:not([hidden])")
                    assert run("""const [a,c]=d.querySelectorAll('#card-group-menu .split-page');
                      return Math.abs(c.getBoundingClientRect().top-a.getBoundingClientRect().bottom-4)<1""")
                    pointer(point("#card-group-menu .split-page:last-of-type .page-close"),down,up)
                    assert run("""return q('#close-card').open && q('#close-target').textContent===window.second.label &&
                      q('#close-question').textContent==='Close this page in the split?' &&
                      q('#close-context').textContent.includes('The other page will stay open and pinned.') &&
                      q('#close-card-confirm').textContent==='Close page'""")
                    pointer(point("#close-card-confirm"),down,up)
                    time.sleep(.5)
                    assert run("return m.isPinned(window.first) && !m.group(window.first) && !m.find(window.second) && m.find(window.first)!=null && b.tabs.length===11")
                    chord(ctrl,shift,"t")
                    time.sleep(.6)
                    assert run("return m.group(window.first)?.pages.length===2")
                    assert run("return m.isPinned(window.first)")
                    print("PASS split row gap, page prompt, surviving pin and restored pair")
                    run("m.togglePin(window.first)")
                    time.sleep(.3)
                    click("#card-settings")
                    click("#nav-behavior [data-value='Always open']")
                    press("Escape")
                    time.sleep(.55)
                    for row in [".tree-pane",".home-card .side-link:not(:has(.pin-pair))"]:
                        pointer(point(row))
                        sel=row+" ~ .page-close"
                        assert run("""const link=q('%s'),icon=link.querySelector('img'),x=q('%s');
                          const rect=x.getBoundingClientRect(),parent=link.parentElement.getBoundingClientRect();
                          return getComputedStyle(icon).visibility==='visible' && getComputedStyle(x).opacity==='1' &&
                            x.previousElementSibling.getBoundingClientRect().right<=rect.left+1 &&
                            Math.abs(parent.right-rect.right)<1 &&
                            Math.abs(parent.top+parent.height/2-rect.top-rect.height/2)<1"""%(row,sel))
                        pointer(point(sel),down,up)
                        assert run("return q('#close-card').open")
                        if row==".tree-pane":
                            assert run("""return q('#close-question').textContent==='Close this page in the split?' &&
                              q('#close-context').textContent.includes('The other page will stay open.')""")
                            press("Escape")
                        else: pointer(point("#close-card-confirm"),down,up)
                    time.sleep(.5)
                    assert run("return b.tabs.length===11 && m.group(window.first)?.pages.length===2")
                    print("PASS sidebar hover, favicon alignment, cancel pane close and close standalone card")
                call("Marionette:Quit",flags=["eForceQuit"])
                return
            if "--peek" in sys.argv:
                def content():
                    index=run("return Array.from(b.tabs).indexOf(t)")
                    call("Marionette:SetContext",value="content")
                    handles=call("WebDriver:GetWindowHandles")
                    call("WebDriver:SwitchToWindow",handle=handles[index])
                def follow(path,external=False,modified=False):
                    content()
                    js("""const a=document.createElement('a'),u=new URL(%s,location.href);
                       if (%s) u.hostname='localhost';
                       a.href=u.href;a.textContent='Open article';a.style='position:fixed;inset:0;z-index:1000';document.body.replaceChildren(a)"""%(json.dumps(path),json.dumps(external)))
                    call("Marionette:SetContext",value="chrome")
                    if modified: call("WebDriver:PerformActions",actions=[dict(type="key",id="keyboard",actions=[dict(type="keyDown",value=shift)])])
                    pointer(point(".peek-panel browser[type=content]" if run("return !!m.peek") else ".live-card[data-current] browser[type=content]"),down,up)
                    if modified: call("WebDriver:PerformActions",actions=[dict(type="key",id="keyboard",actions=[dict(type="keyUp",value=shift)])])
                    time.sleep(.65)
                    print(path,run("return [!!m.peek,b.tabs.length,t.linkedBrowser.currentURI.spec,m.rows().flatMap(r=>r.tabs).length]"))
                if restore:
                    assert run("return !m.peek && b.tabs.length===15 && m.group(t)?.pages.length===2")
                    print("PASS open Peek omitted from restored session")
                else:
                    run("m.reopen(t,1)")
                    time.sleep(1)
                    assert run("return m.context(t)===1")
                    run("""window.source=t;m.togglePin(t);
                      window.closedCount=()=>ChromeUtils.importESModule("moz-src:///browser/components/sessionstore/SessionStore.sys.mjs").SessionStore.getClosedTabCountForWindow(window);
                      window.beforePeek=window.closedCount()""")
                    time.sleep(.35)
                    content()
                    js("""const a=document.createElement('a');a.href='http://localhost/canceled';a.textContent='Cancel';
                       a.onclick=e=>{e.preventDefault();a.dataset.handled='yes'};a.style='position:fixed;inset:0;z-index:1000';document.body.replaceChildren(a)""")
                    call("Marionette:SetContext",value="chrome")
                    pointer(point(".live-card[data-current] browser[type=content]"),down,up)
                    assert run("return !m.peek && b.tabs.length===12")
                    content()
                    assert js("return document.querySelector('a').dataset.handled==='yes'")
                    call("Marionette:SetContext",value="chrome")
                    print("PASS site-canceled link")
                    for action in ["blank","confirm","noopener"]:
                        content()
                        target=js("return new URL('/article',location.href).href.replace('127.0.0.1','localhost')") if action=="noopener" else "/article"
                        handler = "window.open(%s,'_blank',%s)" % (json.dumps(target),json.dumps("noopener" if action=="noopener" else ""))
                        js("""const a=document.createElement("a");a.href="/article";a.target="_blank";
                          a.textContent="Article";a.style="position:fixed;inset:0;z-index:1000";
                          if (%s) a.setAttribute("onclick", %s);
                          document.body.replaceChildren(a)""" % (json.dumps(action!="blank"),
                            json.dumps("event.preventDefault();this.textContent='Confirm';this.setAttribute('onclick',"+
                                       json.dumps("event.preventDefault();"+handler)+")")))
                        call("Marionette:SetContext",value="chrome")
                        pointer(point(".live-card[data-current] browser[type=content]"),down,up)
                        if action!="blank":
                            assert run("return !m.peek && b.tabs.length===12")
                            pointer(point(".live-card[data-current] browser[type=content]"),down,up)
                        time.sleep(.55)
                        print(action,run("return [!!m.peek,b.tabs.length,t.linkedBrowser.currentURI.spec]"))
                        assert run("return m.peek?.tab===t && m.peek.source===window.source && t.linkedBrowser.currentURI.filePath==='/article' && m.context(t)===1")
                        press("Escape")
                        time.sleep(.45)
                        assert run("return !m.peek && t===window.source && b.tabs.length===12")
                    follow("/same")
                    assert run("return !m.peek && t.linkedBrowser.currentURI.filePath==='/same'")
                    follow("/external",True)
                    shot("peek")
                    assert run("return !!m.peek && m.peek.source===window.source && m.rows().flatMap(r=>r.tabs).length===12")
                    assert run("return m.context(t)===1 && t.linkedBrowser.contentPrincipal.originAttributes.userContextId===1")
                    follow("/second")
                    assert run("return t.linkedBrowser.currentURI.filePath==='/second'")
                    run("""window.savedPeek=m.peek;window.other=m.rows().flatMap(r=>r.tabs).find(tab=>tab!==window.source);
                        m.jumpCard(window.other)""")
                    time.sleep(.35)
                    assert run("""return !m.peek && t===window.other && m.peekFor(window.source)===window.savedPeek &&
                        !b.tabpanels.hasAttribute('peeking') && !!q('#pins-sidebar .pins-grid .peek-badge')""")
                    assert run("""return m.openPeek(t.linkedBrowser,'https://example.invalid/second-peek',
                        {triggeringPrincipal:t.linkedBrowser.contentPrincipal})""")
                    run("window.otherPeek=m.peek")
                    pointer(point("#pins-sidebar .pins-grid button:has(.peek-badge)"),down,up)
                    time.sleep(.4)
                    assert run("return m.peek===window.savedPeek && t===m.peek.tab && t.linkedBrowser.currentURI.filePath==='/second'")
                    run("m.jumpCard(window.other)")
                    time.sleep(.3)
                    assert run("return m.peek===window.otherPeek && t===m.peek.tab")
                    press("Escape")
                    time.sleep(.4)
                    assert run("return !m.peek && !m.peekFor(window.other) && t===window.other")
                    run("m.jumpCard(window.source)")
                    time.sleep(.3)
                    assert run("return m.peek===window.savedPeek && t===m.peek.tab")
                    print("PASS pinned badge returns to the original live Peek")
                    pointer(point("#peek-back"),down,up)
                    time.sleep(.4)
                    assert run("return t.linkedBrowser.currentURI.filePath==='/external'")
                    press("Escape")
                    time.sleep(.45)
                    assert run("return !m.peek && t===window.source && b.tabs.length===12")
                    assert run("return window.closedCount()===window.beforePeek")
                    print("PASS container, same-site navigation, external Peek, history, dismissal without undo entry")
                    run("Services.prefs.setBoolPref('cardbrowser.peek.external',false)")
                    content()
                    js("""const a=document.createElement('a');a.href='/return';a.target='_blank';
                        a.textContent='Normal card';a.style='position:fixed;inset:0;z-index:1000';document.body.replaceChildren(a)""")
                    call("Marionette:SetContext",value="chrome")
                    pointer(point(".live-card[data-current] browser[type=content]"),down,up)
                    time.sleep(.5)
                    assert run("return t!==window.source && m.graph().parent.get(t)===window.source")
                    run("Services.prefs.setBoolPref('cardbrowser.confirmClose',false);m.requestClose(t)")
                    time.sleep(.65)
                    assert run("""const r=window.source.linkedBrowser.getBoundingClientRect();
                      const deck=b.tabpanels.getBoundingClientRect();
                      return t===window.source && b.tabs.length===12 && r.left>=-1 && r.top>=0 && Math.abs(r.left-deck.left)<100 && r.top<160 && r.width>200""")
                    run("Services.prefs.clearUserPref('cardbrowser.peek.external')")
                    print("PASS disabled Peek opens normal card and closing focused child returns canvas to parent")
                    follow("/keep",modified=True)
                    assert run("return !!m.peek")
                    content()
                    js("document.body.dataset.test='preserved';window.scrollTo(0,300)")
                    call("Marionette:SetContext",value="chrome")
                    pointer(point("#peek-keep"),down,up)
                    time.sleep(.5)
                    assert run("return !m.peek && m.graph().parent.get(t)===window.source && m.find(t)===m.find(window.source)")
                    content()
                    assert js("return document.body.dataset.test==='preserved' && scrollY===300")
                    call("Marionette:SetContext",value="chrome")
                    print("PASS Shift-click, keep document, scroll, flow and connection")
                    follow("/dismiss",modified=True)
                    assert run("return !!m.peek")
                    pointer(point(".peek-panel .peek-shade") | {"x":run("return Math.floor(q('.peek-shade').getBoundingClientRect().left)+10")},down,up)
                    assert run("return !m.peek && b.tabs.length===13")
                    follow("/pin",modified=True)
                    pointer(point("#peek-pin"),down,up)
                    time.sleep(.4)
                    assert run("return m.isPinned(t) && !m.peek")
                    follow("/split",modified=True)
                    pointer(point("#peek-split"),down,up)
                    time.sleep(.55)
                    assert run("return m.group(t)?.pages.length===2 && !m.peek && m.context(t)===1")
                    print("PASS outside dismissal, pin, split and container")
                    follow("/temporary",modified=True)
                    assert run("return !!m.peek")
                call("Marionette:Quit",flags=["eForceQuit"])
                return
            if "--dock" in sys.argv:
                def check_dock(right=False,fly=False):
                    time.sleep(.45)
                    width=run("""const s=q('#pins-sidebar').getBoundingClientRect(),h=b.tabpanels.getBoundingClientRect(),f=q('#fly')?.getBoundingClientRect();
                        return [s.x,s.right,h.x,h.right,f?.x,f?.right,s.width]""")
                    print("geometry",width)
                    a,z,x,y,l,r,w=width
                    assert w>=240 and y-x>500 and abs((a-y) if right else (z-x))<2
                    if fly: assert abs(x-l)<2 and abs(y-r)<2
                if restore:
                    check_dock(True)
                    assert run("return q('#pins-sidebar').offsetWidth===375 && q('.tree-switch').getAttribute('aria-expanded')==='false'")
                    print("PASS saved sidebar size, side and branch collapse")
                else:
                    click("#nav-behavior [data-value='Always open']")
                    check_dock()
                    run("const [a,c,e,f]=m.flows[0].tabs;m.connect(a,c,true);m.connect(c,e,true);m.connect(a,f,true);m.connect(e,m.flows[1].tabs[0],true);m.organize()")
                    time.sleep(.65)
                    pointer(point(".tree-limb > .tree-stem"))
                    assert run("""const root=q('.tree-branch'),controls=root.querySelectorAll(':scope > .tree-row > .tree-switch,:scope > .tree-limb > .tree-stem');
                      return controls.length===3 && [...controls].every(n=>window.getComputedStyle(n,'::before').borderLeftWidth==='2px' &&
                        window.getComputedStyle(n).backgroundColor==='rgba(0, 0, 0, 0)' && !n.title) &&
                        window.getComputedStyle(q('.tree-branch .tree-branch .tree-switch'),'::before').borderLeftWidth==='1px'""")
                    print("PASS full branch hover, transparent hit areas and independent nested branch")
                    shot("dock")
                    run("""window.routingCost=[];
                      const moves=[m.board()[0]];
                      function sample(){
                        const i=window.routingCost.length;
                        let start;
                        window.requestAnimationFrame(()=>start=window.performance.now());
                        m.moveLines(moves,-i,0);
                        window.requestAnimationFrame(()=>{
                          window.routingCost.push(window.performance.now()-start);
                          if(i<59) sample();else m.moveLines([],0,0);
                        });
                      }
                      sample();""")
                    for _ in range(80):
                        time.sleep(.1)
                        if run("return window.routingCost.length===60"): break
                    times=sorted(run("return window.routingCost"))
                    print("60 drag routing samples (ms) median, p95, max",times[29],times[56],times[-1])
                    start=point(".map-tile[data-active]")
                    connector="return [...d.querySelectorAll('#connection-lines g path')].map(p=>p.getAttribute('d'))"
                    old=run(connector)
                    pointer(start,down,start|dict(x=start["x"]-100,y=start["y"]+8,duration=450))
                    paths=run(connector)
                    assert any("Q" in path and path!=old[i] for i,path in enumerate(paths)),(old,paths)
                    pointer(up)
                    print("PASS live obstacle routing before release")
                    assert run("return d.querySelectorAll('.tree-stem').length===4")
                    pointer(point(".tree-limb .tree-limb .tree-stem"),down,up)
                    assert run("return d.querySelectorAll('.tree-stem').length===2")
                    click(".tree-switch[aria-expanded=false]")
                    assert run("return d.querySelectorAll('.tree-stem').length===4")
                    press("F8")
                    check_dock(fly=True)
                    click("#nav-side [data-value=Right]")
                    check_dock(True,True)
                    start=point(".tree-resize")
                    pointer(start,down,start|dict(x=start["x"]-60),up)
                    check_dock(True,True)
                    shot("dock-flows")
                    print("PASS both edges, nested clickable lines and Flows resizing")
                    press("Escape")
                    check_dock(True)
                    click(".tree-switch")
                    chord(alt,shift,"b")
                    assert run("return b.tabpanels.clientWidth>1400")
                    chord(alt,shift,"b")
                    check_dock(True)
                    print("PASS temporarily folded dock")
                call("Marionette:Quit",flags=["eForceQuit"])
                return
            if "--links" in sys.argv:
                stats="return [m.graph().cards.length,m.graph().edges.length,m.graph().parent.size,d.querySelectorAll('.home-card').length,d.querySelectorAll('.reference').length,d.querySelectorAll('#connection-lines g path').length]"
                print("initial",run(stats))
                if restore:
                    assert run("return m.graph().edges.length===2 && m.graph().parent.size===1 && m.activeSpace().folded.includes(m.flows[2].id)")
                    if run("return q('#pins-sidebar').hidden"): chord(alt,shift,"b")
                    assert run("return d.querySelectorAll('.tree-related').length===2 && !q('.reference .tree-related')")
                    click(".tree-related")
                    click("#connections-menu .edge-row button:last-child")
                    assert run("return !q('.tree-related') && m.graph().edges.length===1 && m.graph().parent.size===1")
                    click(".reference .tree-options")
                    click("#connections-menu button:last-child")
                    assert run("return m.graph().parent.size===0 && m.graph().cards.length===13")
                    print("PASS restored links, folded flow, unlink without closing")
                    start=point(".tree-resize")
                    pointer(start,down,start|dict(x=start["x"]+85),up)
                    assert run("return q('#pins-sidebar').offsetWidth===400")
                    print("PASS sidebar resize")
                    from sidebar_drag import drag_row
                    def drag_tree(source, target, ratio=.5, shift=False):
                        points=run("""const row=i=>d.querySelectorAll('.home-card')[i];
                        const point=(node,ratio)=>{
                          const r=node.getBoundingClientRect();
                          return {x:Math.round(r.left+40),y:Math.round(r.top+r.height*ratio)};
                        };
                        const target="""+json.dumps(target)+""";
                        return [point(row("""+str(source)+""").querySelector('.side-link'),.5),
                          point(typeof target==="string"?q(target):row(target),"""+str(ratio)+""")]""")
                        drag_row(call,*points,shift=shift)
                    drag_tree(2,0,shift=True)
                    time.sleep(.25)
                    assert run("return m.graph().parent.get(m.flows[0].tabs[2])===m.flows[0].tabs[0]")
                    drag_tree(1,2,.1)
                    time.sleep(.25)
                    assert run("return m.graph().parent.size===0")
                    drag_tree(2,".side-flow-heading:nth-last-child(2 of .side-flow-heading) .side-flow")
                    time.sleep(.25)
                    assert run("return m.flows[0].tabs.length===3")
                    print("PASS sidebar drag handlers for reparent, reorder and move")
                    run("const a=m.flows[0].tabs;window.rootCard=a[1];m.connect(a[1],a[2],true)")
                    for action,pending in [("Sleep branch",True),("Wake branch",False)]:
                        run("m.openLinks(window.rootCard,q('.side-flow'));[...q('#connections-menu').querySelectorAll('button')].find(n=>n.textContent==="+json.dumps(action)+").click()")
                        for _ in range(40):
                            time.sleep(.2)
                            if run("return m.graph().branch(window.rootCard).every(p=>p.hasAttribute('pending')==="+json.dumps(pending)+")"): break
                        else: raise AssertionError(action)
                    print("PASS sleep and wake branch")
                else:
                    pointer(point(".live-card[data-current] .card-strip"))
                    pointer(point("#canvas-socket"),down,up)
                    assert run("return !!q('#connections-menu:popover-open')")
                    press("Escape")
                    time.sleep(.35)
                    call("Marionette:SetContext",value="content")
                    js("const link=document.createElement('a');link.href='/links-test';link.textContent='Child';link.style='position:fixed;inset:0;z-index:1000';document.body.append(link)")
                    call("Marionette:SetContext",value="chrome")
                    call("WebDriver:PerformActions",actions=[dict(type="key",id="keyboard",actions=[dict(type="keyDown",value=ctrl)])])
                    pointer(point(".live-card[data-current] browser[type=content]"),down,up)
                    call("WebDriver:PerformActions",actions=[dict(type="key",id="keyboard",actions=[dict(type="keyUp",value=ctrl)])])
                    time.sleep(.65)
                    print("real link",run(stats))
                    assert run("return m.graph().parent.size===1 && m.graph().children.has(t)")
                    run("window.child=m.graph().children.get(t)[0];m.restoreCamera({zoom:.2,x:-150,y:-150})")
                    time.sleep(.6)
                    pointer(point(".map-tile[data-active]"))
                    pointer(point("#canvas-socket"),down,point(".map-tile:nth-child(6)"),up)
                    print("manual",run(stats))
                    assert run("return m.graph().edges.length===2 && !!q('#connection-lines .related')")
                    print("PASS real Ctrl+click parent and Quick Connect menu")
                    time.sleep(1)
                    print("auto",run(stats))
                    assert run("return m.graph().parent.get(window.child)===t && !m.connect(window.child,t,true)")
                    if run("return q('#pins-sidebar').hidden"): chord(alt,shift,"b")
                    assert run("""window.sourceCard=t;window.peer=m.graph().related.get(t)[0];
                        const rows=[...d.querySelectorAll('.tree-row')].filter(r=>[t,window.child,window.peer].includes(r.cardTab));
                        return rows.length===3 && rows.every(r=>r.classList.contains('home-card') &&
                          !!r.querySelector('.tree-switch')===(r.cardTab===t) &&
                          (r.querySelector('.tree-related')?.textContent||'')===(r.cardTab===window.child?'':'1'))""")
                    click(".tree-branch > .tree-row .tree-related")
                    assert run("return d.querySelectorAll('#connections-menu .edge-row').length===1 && !q('#connections-menu details')")
                    shot("connections")
                    click("#connections-menu .edge-row button")
                    assert run("return t===window.peer && d.querySelectorAll('.tree-row [aria-current=true]').length===1")
                    click(".tree-row:has([aria-current=true]) .tree-related")
                    click("#connections-menu .edge-row button")
                    assert run("return t===window.sourceCard && m.graph().parent.get(window.child)===t")
                    assert run("""window.localPeer=m.find(t).tabs.find(p=>p!==t && p!==window.child && p!==window.peer);
                        return m.connect(t,window.localPeer) && !m.connect(window.localPeer,t)""")
                    click(".tree-branch > .tree-row .tree-switch")
                    assert run("""return !q('.tree-limb') && q('.tree-branch .tree-related').textContent==='2' &&
                        d.querySelectorAll('.tree-related').length===3 && !q('.reference')""")
                    click(".tree-branch .tree-related")
                    assert run("return d.querySelectorAll('#connections-menu .edge-row').length===2")
                    click("#connections-menu .edge-row:last-child button:last-child")
                    assert run("return m.graph().related.get(t)[0]===window.peer && q('.tree-branch .tree-related').textContent==='1'")
                    click(".tree-branch > .tree-row .tree-switch")
                    print("PASS three distinct rows, one child and reciprocal Related counts and jumps")
                    run("m.moveCard(window.child,m.flows[1]);m.organize()")
                    time.sleep(.5)
                    if run("return q('#pins-sidebar').hidden"): chord(alt,shift,"b")
                    print("tree",run(stats))
                    assert run(stats)[:5]==[13,2,1,13,1],run(stats)
                    assert run("return q('.reference .side-link').cardTab===window.child")
                    click(".reference .side-link")
                    assert run("return t===window.child && !q('.reference [aria-current=true]') && q('.home-card [aria-current=true]').cardTab===t")
                    run("m.jumpCard(window.sourceCard)")
                    time.sleep(.35)
                    if not run("return q('#pins-sidebar').hidden"): chord(alt,shift,"b")
                    # F8 intentionally ignores keyboard events from the sidebar.
                    run("b.selectedBrowser.focus()")
                    press("F8")
                    time.sleep(.6)
                    assert run("return d.querySelectorAll('#fly .link-count').length===3 && q('#fly .link-count').parentNode.firstChild.classList.contains('preview')")
                    press("Escape")
                    time.sleep(.5)
                    run("m.arrangeBranch(m.graph().branch(t))")
                    time.sleep(.55)
                    assert run("return m.coordinates.get(t).x<m.coordinates.get(window.child).x")
                    print("PASS Flows indicators and organize branch")
                    run("m.keepView(()=>b.removeTab(window.child,{animate:false}))")
                    time.sleep(.5)
                    assert run("return m.graph().edges.length===1")
                    chord(ctrl,shift,"t")
                    time.sleep(.7)
                    print("undo",run(stats))
                    assert run("return m.graph().parent.size===1")
                    if run("return q('#pins-sidebar').hidden"): chord(alt,shift,"b")
                    run("d.querySelectorAll('.side-flow')[2].click()")
                    assert run("return m.activeSpace().folded.includes(m.flows[2].id)")
                    print("PASS manual drag, automatic parent, cycle rejection, move, sidebar and recovery")
                call("Marionette:Quit",flags=["eForceQuit"])
                return
            if "--free" in sys.argv:
                def pos():
                    return run("return m.board().map(({x,y,locked})=>[x,y,locked])")
                def shift_card(sel,dx,dy):
                    start=point(sel)
                    pointer(start,down,start|dict(x=start["x"]+dx,y=start["y"]+dy,duration=260),up)
                    time.sleep(.35)
                if restore:
                    assert run("return m.activeSpace().free && m.coordinates.get(m.flows[0].tabs[0])?.locked")
                    assert json.loads((profile/"xy.json").read_text())==pos(),pos()
                    print("PASS layout and lock restored on restart")
                else:
                    print("initial",pos())
                    before=pos()
                    shift_card(".live-card[data-current] .card-site",139,97)
                    print("moved",pos(),run("return [m.placing(),m.activeSpace().free,m.camera()]"))
                    assert pos()[0][:2]==[128,96] and pos()[1:]==before[1:]
                    assert run("return !q('#urlbar-container:focus-within')")
                    shift_card(".live-card[data-current] .card-site",-125,-92)
                    assert pos()[0][:2]==[0,0]
                    print("PASS live header drag, grid and edge snaps")
                    run("m.restoreCamera({zoom:.2,x:-200,y:-200})")
                    time.sleep(.4)
                    dimensions="const a=m.board()[0];return [a.w,a.h]"
                    original=run(dimensions)
                    shift_card(".map-tile[data-active] .corner-grip",-25,-25)
                    print("resized",original,run(dimensions))
                    assert run(dimensions)==[n-125 for n in original]
                    shift_card(".map-tile[data-active] .right-grip",21,0)
                    shift_card(".map-tile[data-active] .bottom-grip",0,21)
                    assert run(dimensions)==original and pos()==before
                    print("PASS map resize corner and snapping to adjacent edges")
                    shift_card(".map-tile[data-active]",260,40)
                    print("map drag",pos())
                    assert pos()[0][:2]==[1312,192] and pos()[1:]==before[1:]
                    print("empty surface",run("return d.elementsFromPoint(800,480).map(el=>el.localName+'#'+el.id)"))
                    pointer(dict(type="pointerMove",duration=120,x=800,y=480,origin="viewport"),dict(type="pointerDown",button=2),dict(type="pointerUp",button=2))
                    assert run("return !!q('#canvas-menu:popover-open')")
                    chord("\ue00c")
                    assert not run("return !!q('#canvas-menu:popover-open')")
                    print("PASS canvas context menu")
                    initial=pos()
                    run("m.boardNodes([m.flows[1].tabs[0]])[0].dataset.test='second'")
                    call("WebDriver:PerformActions",actions=[dict(type="key",id="keyboard",actions=[dict(type="keyDown",value=shift)])])
                    for sel in [".map-tile[data-active]",".map-tile[data-test=second]"]:
                        pointer(point(sel),down,up)
                    call("WebDriver:PerformActions",actions=[dict(type="key",id="keyboard",actions=[dict(type="keyUp",value=shift)])])
                    assert run("return d.querySelectorAll('.map-tile[data-picked]').length")==2
                    shift_card(".map-tile[data-test=second]",60,40)
                    after=pos()
                    assert after[4]!=initial[4] and all(after[0][i]-initial[0][i]==after[4][i]-initial[4][i] for i in (0,1))
                    chord("\ue00c")
                    run("m.undoCanvas()")
                    time.sleep(.35)
                    assert pos()==initial
                    print("PASS multi-select, drag and undo")
                    run("m.toggleLock(t)")
                    time.sleep(.35)
                    start=pos()
                    run("m.organize()")
                    time.sleep(.5)
                    assert pos()[0]==start[0] and pos()[1:]!=start[1:]
                    run("m.undoCanvas()")
                    time.sleep(.3)
                    assert pos()==start
                    print("PASS zoom-correct drag, locks, organize and undo")
                    run("m.organize();m.focusCard(t)")
                    time.sleep(.45)
                    assert run("return Math.abs(q('.live-card[data-current]').getBoundingClientRect().x-b.tabpanels.getBoundingClientRect().x)<2")
                    run("m.toggleFit()")
                    time.sleep(.4)
                    assert run("return m.isFitted(t)")
                    assert run("return [...d.querySelectorAll('.live-card[data-current] .card-strip :is(.card-align,.wire-port)')].every(e=>!e.getClientRects().length) && !!q('.live-card[data-current] .card-close svg')")
                    run("m.toggleFit()")
                    time.sleep(.45)
                    assert run("return !m.isFitted(t)")
                    run("m.join(m.flows[1].tabs[2],m.flows[1].tabs[1],'Servers')")
                    time.sleep(.4)
                    assert run("const [a,c]=m.group(m.flows[1].tabs[1]).pages;return m.coordinates.get(a)===m.coordinates.get(c)")
                    assert run("const boxes=m.board();return boxes.every((a,i)=>boxes.slice(i+1).every(b=>a.x+a.w<=b.x||b.x+b.w<=a.x||a.y+a.h<=b.y||b.y+b.h<=a.y))")
                    print("PASS focus, fit, restore and split card")
                    run("m.fitCanvas()")
                    time.sleep(.5)
                    shot("free")
                    (profile/"xy.json").write_text(json.dumps(pos()))
                call("Marionette:Quit",flags=["eForceQuit"])
                return
            if restore:
                assert run("return m.workspacePins().length===12 && !q('#nav-depth') && !q('#pins-sidebar').hidden")
                press("F8")
                time.sleep(.4)
                assert run("return q('#fly').dataset.layout==='Compact' && q('.flow').dataset.layout==='Grid'")
                assert run("return q('#fly').dataset.size==='Custom' && q('#fly .tile').offsetWidth===144 && m.workspacePins().filter(m.isFavorite).length===1 && q('#pins-sidebar .pins-grid').children.length===12")
                assert run("return d.documentElement.hasAttribute('kivo-frame')")
                print("PASS saved favorite, navigation preferences, theme and custom size")
                run("const pin=m.workspacePins().find(m.isFavorite);m.toggleFavorite(pin);window.testPin=pin")
                assert run("return !q('#card-shortcuts').children.length && m.isPinned(window.testPin)")
                run("m.toggleFavorite(window.testPin);m.togglePin(window.testPin);m.togglePin(window.testPin)")
                assert run("return !m.isFavorite(window.testPin) && !q('#card-shortcuts').children.length")
                print("PASS removing a favorite keeps the pin and re-pinning clears favorite status")
            else:
                run("for(const {tabs} of m.rows())for(const tab of tabs)m.togglePin(tab);window.startTab=t")
                time.sleep(.4)
                assert run("return !q('.pins-more') && !q('#card-shortcuts button')")
                pointer(point("#pins-button"),down,up)
                pointer(point("#pinned-cards .pins-grid .nav-card:first-child"),dict(type="pointerDown",button=2),dict(type="pointerUp",button=2))
                assert run("return !!q('#card-menu [data-action=pin]') && !q('#card-menu [data-action=favorite]')")
                press("Escape")
                run("m.toggleFavorite(window.startTab)")  # Simulate legacy profile metadata.
                assert run("return q('#card-shortcuts').children.length===0 && m.isFavorite(window.startTab)")
                if run("return !!q('#pinned-cards:popover-open')"): press("Escape")
                run("Services.prefs.setBoolPref('cardbrowser.confirmClose',false);m.requestClose(t)")
                assert run("return q('#close-card').open && !q('#close-card label').getClientRects().length")
                press("Escape")
                time.sleep(.3)
                print("PASS pin menu and pinned close protection")
                pointer(point("#pins-button"),down,point("#pins-button")|dict(y=75))
                assert run("return d.querySelectorAll('#pinned-cards .nav-card').length===12")
                pointer(point("#pinned-cards .nav-card:nth-child(10)"))
                print("aim",run("return [!!m.pinGesture,!!m.pinGesture?.hit,q('#pinned-cards')?.matches(':popover-open')]"))
                pointer(up)
                print("gesture",run("return [m.workspacePins().indexOf(t),!!q('#pinned-cards:popover-open')]"))
                assert run("return t===m.workspacePins()[9] && !q('#pinned-cards:popover-open')")
                chord(alt,shift,"q")
                assert run("return t===window.startTab")
                chord(alt,shift,"r")
                assert run("return !!q('#recent-cards:popover-open button')")
                press("Enter")
                time.sleep(.25)
                assert run("return t===m.workspacePins()[9]")
                print("PASS press-drag-release, previous and recent")
                for selector in ["#pins-button"]:
                    for visible in [True,False]:
                        pointer(point(selector),down,up)
                        assert run("return !!q('#pinned-cards:popover-open')")==visible,selector
                print("PASS pin toggle")
                pointer(point("#pins-button"),down,up)
                pointer(point("#pinned-cards .pins-grid .nav-card:nth-child(12)"),down,point("#pinned-cards .pins-grid .nav-card:first-child")|dict(x=point("#pinned-cards .pins-grid .nav-card:first-child")["x"]-10),up)
                assert run("return m.workspacePins()[0]===m.rows()[2].tabs[3]")
                click(".pins-tabs button:last-child")
                assert run("return d.querySelectorAll('#pinned-cards .unpin').length===12")
                press("Escape")
                click("#card-settings")
                run("const i=q('#settings-search');i.value='sidebar';i.dispatchEvent(new window.Event('input'))")
                click(".match-next")
                assert run("return q('.match-hint').textContent.startsWith('2 /')")
                click(".match-prev")
                assert run("return q('.match-hint').textContent.startsWith('1 /')")
                for sel,value in [("behavior","Auto-hide"),("side","Right")]:
                    click("#nav-"+sel+" [data-value='"+value+"']")
                click("#card-options header button")
                assert run("return !q('#nav-placement') && !q('#nav-limit')")
                pointer(dict(type="pointerMove",duration=100,x=1438,y=420,origin="viewport"))
                time.sleep(.3)
                print("edge",run("return [q('#pins-edge').getBoundingClientRect().right,q('#pins-sidebar').hidden]"))
                assert run("return !q('#pins-sidebar').hidden && !!q('.side-flow') && !!q('.pins-grid .nav-card')")
                click(".side-flow")
                assert run("return q('.side-flow').getAttribute('aria-expanded')==='false'")
                click(".side-flow")
                assert run("return d.querySelectorAll('#pins-sidebar .pins-grid button').length===12 && !q('#pins-sidebar .home-card')")
                print("PASS single pinned grid without duplicate rows")
                click("#card-settings")
                click("#nav-behavior [data-value='Always open']")
                click("#card-options header button")
                assert run("return !q('#nav-depth') && !q('#pins-sidebar').hidden")
                assert run("return !!q('#pins-sidebar .side-controls .side-filter')")
                pointer(point(".side-heading"),dict(type="pointerDown",button=2),dict(type="pointerUp",button=2))
                assert run("return !!q('#sidebar-options:popover-open')")
                click("#sidebar-options [title=Lagoon]")
                assert run("return d.documentElement.hasAttribute('kivo-frame')")
                shot("frame")
                click("#sidebar-options .frame-line button")
                sel="#pins-sidebar .pins-grid .nav-card[aria-current=false]"
                pointer(point(sel),dict(type="pointerDown",button=2),dict(type="pointerUp",button=2))
                assert run("return !q('#card-menu [data-action=sidebar]')")
                run("q('#card-menu').hidePopover()")
                pointer(point(".side-heading"),dict(type="pointerDown",button=2),dict(type="pointerUp",button=2))
                assert run("return !!q('#sidebar-options:popover-open')")
                click("#sidebar-options .frame-line button")
                pointer(point(sel))
                assert run("window.sleepTarget=q('#pins-sidebar .pins-grid .nav-card[aria-current=false]').cardTab;return m.hoveredCard()===window.sleepTarget")
                chord(alt,shift,"z")
                time.sleep(.65)
                assert run("return window.sleepTarget.hasAttribute('pending')")
                press("F8")
                time.sleep(.55)
                shot("frame-grid")
                assert run("const face=q('#fly .asleep .sleep-face'),chip=face.lastChild.getBoundingClientRect();return chip.height>0 && chip.bottom<=face.parentNode.getBoundingClientRect().bottom")
                pointer(point("#pins-sidebar .pins-grid .nav-card:has(img[data-sleeping])"))
                chord(alt,shift,"z")
                assert run("return !window.sleepTarget.hasAttribute('pending')")
                press("Escape")
                time.sleep(.5)
                print("PASS sidebar theme, hover sleep on canvas, compact sleep badge and hover wake in Flows")
                run("b.tabpanels.dispatchEvent(new window.WheelEvent('wheel',{bubbles:true,cancelable:true,altKey:true,deltaY:2000,clientX:420,clientY:380}))")
                time.sleep(.5)
                print("map",run("return [d.querySelectorAll('.map-tile').length,d.querySelectorAll('.live-card').length]"))
                assert run("return !!q('.map-tile') && !q('.live-card') && m.activeSpace().canvas.zoom===.05")
                shot("map")
                click(".map-tile")
                chord(alt,shift,"b")
                assert run("return !q('#pins-edge').hidden && q('#pins-sidebar').hidden")
                pointer(dict(type="pointerMove",duration=100,x=1433,y=502,origin="viewport"),down,up)
                assert run("return !q('#pins-sidebar').hidden")
                chord(alt,shift,"b")
                chord(alt,shift,"q")
                assert run("return !!q('.map-tile') && t===m.workspacePins()[10]")
                click(".map-tile")
                run("for (const tab of [...m.flows[1].tabs]) m.moveCard(tab,m.flows[0])")
                press("F8")
                time.sleep(.4)
                click("#fly .overview-settings")
                assert run("return q('#fly').dataset.layout==='Grid' && q('#fly').dataset.size==='Compact' && q('#fly .tile').offsetWidth===200")
                click("#fly-settings .preview-sizes button:last-child")
                run("const i=q('.custom-preview input[type=number]');i.value=144;i.dispatchEvent(new window.Event('change'))")
                time.sleep(.3)
                shot("custom-size")
                assert run("const tile=q('#fly .tile');return tile.offsetWidth===144 && tile.offsetHeight===90")
                click("#fly-settings .fly-sizes button:first-child")
                assert run("return q('#fly .tile').offsetWidth===144 && q('#fly .tile').offsetHeight===90")
                click("#fly-settings .fly-sizes button:nth-child(2)")
                assert run("const row=q('#fly .row');return q('#fly').dataset.layout==='Grid' && row.lastChild.offsetTop>row.firstChild.offsetTop && row.scrollWidth<=row.clientWidth+1")
                click("#fly-settings .fly-sizes button:nth-child(3)")
                assert run("return q('#fly').dataset.layout==='Compact'")
                press("Escape")
                time.sleep(.2)
                click("#fly .flow-settings")
                click("#fly-settings .fly-sizes button:nth-child(3)")
                press("Escape")
                time.sleep(.4)
                shot("nav")
                assert run("return q('.flow').dataset.layout==='Grid'")
                run("q('.flow:last-child .tile').dispatchEvent(new window.WheelEvent('wheel',{bubbles:true,altKey:true,deltaY:-120,clientX:350,clientY:710}))")
                time.sleep(.75)
                assert run("return !q('#fly') && !!q('.map-tile') && Number.isFinite(m.activeSpace().canvas.x)")
                print("PASS edge, sidebar, semantic tiles, global and per-flow layouts")
            call("Marionette:Quit",flags=["eForceQuit"])
            return
        if "--pins" in sys.argv:
            def order():
                return run("return [...q('#pins-sidebar .pins-grid').children].map(link=>m.flows[0].tabs.indexOf(link.pinTab))")
            def pointer(*steps):
                call("WebDriver:PerformActions",actions=[dict(type="pointer",id="pin",parameters={"pointerType":"mouse"},actions=list(steps))])
            def point(i,dx=0,dy=0):
                x,y=run("const r=q('#pins-sidebar .pins-grid').children[%d].getBoundingClientRect();return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)]"%i)
                return dict(type="pointerMove",duration=120,x=x+dx,y=y+dy,origin="viewport")
            down=dict(type="pointerDown",button=0)
            up=dict(type="pointerUp",button=0)
            if restore:
                print("restored",order())
                assert order()==[2,0,1] and run("return !!q('#pins-sidebar .pins-grid button:first-child .pin-pair')")
                pointer(point(2),down,up)
                time.sleep(.4)
                assert run("return t===m.flows[0].tabs[1]")
                print("PASS saved pin order and click")
                run("""const w=m.makeSpace('Other');w.flows.push(m.make('Other'));m.spaces.push(w);
                  const [a,c]=m.flows[1].tabs;m.togglePin(a);m.togglePin(c);m.toggleFavorite(a);m.toggleFavorite(c);
                  m.moveCard(a,w.flows[0]);m.moveCard(c,w.flows[0]);
                  window.otherPins=[a,c]""")
                call("WebDriver:PerformActions",actions=[dict(type="key",id="keyboard",actions=[dict(type="keyDown",value=shift)])])
                pointer(point(2),down,point(0,-8),up)
                assert order()==[1,2,0]
                run("m.switchSpace(m.spaces[1])")
                time.sleep(.4)
                assert run("return [...q('#pins-sidebar .pins-grid').children].every((v,i)=>v.pinTab===window.otherPins[i])") and order()==[0,1]
                run("m.switchSpace(m.spaces[0])")
                time.sleep(.4)
                assert order()==[1,2,0]
                print("PASS independent workspace ordering")
            else:
                run("""const [a,c,p,r]=m.flows[0].tabs;m.join(r,p,'Pair');
                  for (const page of [a,c,p]) {m.togglePin(page);m.toggleFavorite(page);}window.original=t""")
                print("initial",order())
                pointer(point(2),down,point(0,-8))
                print("marker",run("return q('#pins-sidebar .pins-grid [data-insert]')?.dataset.insert"))
                assert run("return !!q('#pins-sidebar .pins-grid [data-insert]')")
                pointer(up)
                time.sleep(.3)
                print("moved",order())
                assert order()==[2,0,1] and run("return t===window.original")
                pointer(point(0),down,point(2,8),up)
                assert order()==[0,1,2] and run("return t===window.original")
                pointer(point(1),down,point(0,0,60),up)
                assert order()==[0,1,2] and run("return t===window.original")
                pointer(point(1),down,point(0,-8))
                press("Escape")
                pointer(up)
                assert order()==[0,1,2] and run("return t===window.original")
                pointer(point(2),down,point(0,-8),up)
                assert order()==[2,0,1]
                print("PASS drag both ways, drop outside, escape and selection")
            call("Marionette:Quit",flags=["eForceQuit"])
            return
        if "--history" in sys.argv:
            def click(sel):
                run("q(%s).click()"%json.dumps(sel))
                time.sleep(.35)
            def flip():
                print("replay",run("return q('.history-replay')?.outerHTML"))
                click(".history-replay")
                print(run("return [q('#card-history>p')?.textContent,m.spaces.map(w=>[w.name,w.flows.map(f=>[f.name,f.tabs.length])])]"))
            if restore:
                run("m.openHistory()")
                flip()
                assert run("return m.spaces.length===2 && m.activeSpace().name==='Home' && m.flows.length===3")
                run("""const input=q('#card-history input');input.value='Development';input.oninput()""")
                assert run("return !!q('.history-replay')")
                run("""q('#card-history').hidePopover();m.moveCard(m.flows[2].tabs[1],m.flows[0]);m.openHistory()""")
                assert run("return q('.history-replay:disabled')!==null")
                flip()
                assert run("return m.flows[2].tabs.length===4 && !q('.history-replay:disabled')")
                click(".history-head button")
                click(".history-head button")
                run("m.openHistory()")
                assert run("return !q('.history-entry')")
                print("PASS restart, search, stale action guard, card undo and clearing")
                run("""q('#card-history').hidePopover();const f=m.flows[1];
                  window.order=f.tabs.map(m.identity);m.planDelete(f).commit(null)""")
                time.sleep(1)
                run("m.openHistory()")
                assert run("return d.querySelectorAll('.history-entry').length===1 && !q('.history-pages').open")
                shot("batch")
                click(".history-filters button:nth-child(2)")
                assert run("return d.querySelectorAll('.history-entry').length===1 && !!q('.history-restore-batch')")
                click(".history-filters button:nth-child(4)")
                assert run("return d.querySelectorAll('.history-entry').length===1 && d.querySelectorAll('.history-restore').length===4")
                click(".history-pages summary")
                assert run("return q('.history-pages').open && q('.history-restore').getClientRects().length>0")
                shot("expanded")
                click(".history-child:nth-of-type(2) .history-restore")
                time.sleep(.6)
                run("m.openHistory()")
                click(".history-filters button:nth-child(2)")
                assert run("return q('.history-items').textContent.includes('3 of 4') && m.identity(m.flows[1].tabs[0])===window.order[1]")
                assert run("return d.querySelectorAll('.history-child .history-restore').length===3")
                click(".history-restore-batch")
                time.sleep(1)
                print("recovered",run("return [b.tabs.length,m.flows.map(f=>f.tabs.map(m.identity)),window.order]"))
                assert run("""const f=m.flows[1];return b.tabs.length===12 && f.tabs.length===4 &&
                  f.tabs.every((t,i)=>m.identity(t)===window.order[i]) && m.group(f.tabs[0])?.pages.length===2 && m.isPinned(f.tabs[0])""")
                run("m.openHistory()")
                assert run("return !q('.history-restore-batch')")
                print("PASS filters, partial restore, batch order, groups, pins and duplicate protection")
                call("Marionette:Quit",flags=["eForceQuit"])
                return
            run("""const [web,dev,explore]=m.flows;
              m.join(dev.tabs[1],dev.tabs[0],'Pair');m.togglePin(dev.tabs[0]);
              window.pair=dev.tabs[0];m.planDelete(dev).commit(web);m.openOverview()""")
            time.sleep(.8)
            shot("arrows")
            assert run("return !q('.row-arrow.right').hidden && q('.row-arrow.left').hidden")
            click(".row-arrow.right")
            time.sleep(.6)
            assert run("return !q('.row-arrow.left').hidden && q('.row').scrollLeft>0")
            run("q('.row').scrollLeft=125")
            time.sleep(.25)
            edges=run("""const rect=s=>q(s).getBoundingClientRect(), r=rect('.row');
              return ['left','right'].map(side=>{const a=rect('.row-arrow.'+side);
                return [a.x+a.width/2-r[side],a.left,a.right,rect('.scene').right]})""")
            print("arrow offsets",edges)
            assert all(abs(e[0])<1 and e[2]<=e[3] for e in edges)
            shot("midrow")
            click(".card-history")
            shot("history")
            flip()
            assert run("return m.flows.length===3 && m.find(window.pair)===m.flows[1] && m.isPinned(window.pair) && !!m.group(window.pair)")
            flip()
            assert run("return m.flows.length===2 && m.flows[0].tabs.length===8")
            flip()
            run("q('#card-history').hidePopover();m.keepView(()=>b.removeTab(m.flows[2].tabs[1],{animate:false}))")
            time.sleep(1)
            run("m.openHistory()")
            print(run("return q('#card-history').textContent.slice(0,450)"))
            click(".history-restore")
            time.sleep(.8)
            assert run("return b.tabs.length===12 && m.flows[2].tabs.length===4")
            run("""const w=m.makeSpace('Lab');w.flows.push(m.make('Web'));m.spaces.push(w);
              m.planDelete(m.activeSpace()).commit(w);m.openHistory()""")
            flip()
            assert run("return m.spaces.length===2 && m.activeSpace().name==='Home'")
            flip()
            assert run("return m.spaces.length===1 && m.activeSpace().name==='Lab'")
            print("PASS arrows, group undo, redo, closed page restore, workspace undo/redo")
            call("Marionette:Quit",flags=["eForceQuit"])
            return
        if "--delete" in sys.argv:
            def click(sel):
                run("q(%s).click()"%json.dumps(sel))
                time.sleep(.21)
            def gear(index):
                click("#workspace-switch")
                click(".workspace-entry:nth-of-type(%d) .workspace-settings"%index)
                click("#workspace-menu .delete-collection")
            def row(index):
                click("#fly .flow:nth-child(%d) .flow-settings"%index)
                click("#fly-settings .delete-collection")
            verify="""return m.spaces.map(w=>[w.name,w.flows.map(f=>[f.name,f.tabs.length])])"""
            if restore:
                print("restart",run(verify))
                assert run(verify)==[['Studio',[['Web',4],['Web (2)',8]]]]
                click("#workspace-switch")
                click(".workspace-settings")
                assert run("return q('.delete-collection').disabled")
                run("q('#workspace-menu').hidePopover();b.selectedBrowser.focus()")
                time.sleep(.4)
                for i in range(2):
                    if not run("return !!q('#fly')"):
                        press("F8")
                        time.sleep(.8)
                    print("fly",run("return [!!q('#fly'),d.querySelectorAll('#fly .flow-settings').length]"))
                    row(1)
                    click(".close-option input")
                    click(".confirm-delete")
                    time.sleep(.6)
                    print("after flow close",run(verify))
                assert run(verify)==[['Studio',[['Home',1]]]]
                assert run("return b.tabs.length===1 && m.find(t)===m.flows[0]")
                print("PASS restart, last workspace guard, last page fallback")
                call("Marionette:Quit",flags=["eForceQuit"])
                return
            run("""const w=m.makeSpace('Studio');w.flows.push(m.make('Web'));m.spaces.push(w);
              const f=m.flows[1],[a,c]=f.tabs;m.join(c,a,'Pair');m.togglePin(a);m.save()""")
            press("F8")
            time.sleep(.5)
            row(2)
            shot("delete")
            click(".cancel-delete")
            assert run("return m.flows.length===3 && !!q('#fly')")
            row(2)
            click("#delete-collection .move-space")
            click("#delete-collection .field-list button:last-child")
            click(".confirm-delete")
            print("moved",run(verify))
            assert run("const f=m.spaces[1].flows[0];return f.tabs.length===4 && m.isPinned(f.tabs[0]) && !!m.group(f.tabs[0])")
            row(2)
            click(".close-option input")
            run("window.realCheck=b.runBeforeUnloadForTabs;b.runBeforeUnloadForTabs=async()=>true")
            click(".confirm-delete")
            run("b.runBeforeUnloadForTabs=window.realCheck")
            assert run("return !!q('#delete-canceled') && b.tabs.length===12")
            click("#delete-canceled button")
            row(2)
            click(".confirm-delete")
            print("merged",run(verify))
            gear(2)
            click(".close-option input")
            click(".confirm-delete")
            time.sleep(.7)
            print("closed",run(verify))
            assert run("return b.tabs.length===8 && m.spaces.length===1")
            chord(ctrl,shift,"t")
            time.sleep(.6)
            print("recovered",run(verify))
            assert run("return m.spaces[1].name==='Studio' && m.spaces[1].flows[0].tabs.length===1")
            for i in range(3):
                chord(ctrl,shift,"t")
            time.sleep(.5)
            run("m.keepView(()=>b.removeTab(m.flows[0].tabs[1],{animate:false}))")
            time.sleep(.4)
            gear(1)
            click(".confirm-delete")
            chord(ctrl,shift,"t")
            time.sleep(.5)
            print("active workspace moved",run(verify))
            assert len(run(verify))==1
            assert run("return m.activeSpace().name==='Studio' && b.tabs.length===12")
            print("PASS cancel, group move, refusal, merge, workspace close and recovery")
            call("Marionette:Quit",flags=["eForceQuit"])
            return
        if "--moves" in sys.argv:
            def click(sel):
                run("q(%s).click()"%json.dumps(sel))
                time.sleep(.2)
            verify="""const [home,lab]=m.spaces, dest=lab.flows[1], first=dest.tabs[0];
              return [m.activeSpace()===home,home.flows.length,home.flows[1].tabs.length,
                lab.accent,lab.surface,dest.name,dest.accent,dest.context,dest.tabs.length,
                m.group(first)?.name,m.isPinned(first),m.widths.get(first)]"""
            expected=[True,2,0,'#ffaa77','#123456','Development','#ff96bc',1,8,'Pair',True,840]
            if restore:
                print("restart",run(verify))
                assert run(verify)==expected
                print("PASS persisted moved flow, workspace theme, order, group, size and pin")
                call("Marionette:Quit",flags=["eForceQuit"])
                return
            run("""const w=m.makeSpace('Studio');w.flows.push(m.make('Drafts'));m.spaces.push(w);
              const f=m.flows[1], [a,c]=f.tabs;
              f.accent='#ff96bc';f.context=1;m.widths.set(a,840);m.saveWidth(a);
              m.join(c,a,'Pair');m.togglePin(a);window.active=t;
              window.originalOrder=[...f.tabs,...m.flows[2].tabs];m.save()""")
            click("#workspace-switch")
            assert run("return !q('#workspace-menu .move-flow') && !q('#workspace-menu .move-card')")
            click(".workspace-entry:nth-of-type(2) .workspace-settings")
            run("""for(const [k,v] of [['accent','#ffaa77'],['surface','#123456']]){
              const input=q('#fly-color-workspace-'+k);input.value=v;input.dispatchEvent(new window.Event('input'));
            }""")
            assert run("return t===window.active && m.spaces[1].accent==='#ffaa77'")
            shot("workspace-edit")
            click(".back-spaces")
            shot("workspace-list")
            press("Escape")
            time.sleep(.3)
            press("F8")
            time.sleep(.4)
            row="#fly .flow:nth-child(2) "
            click(row+".flow-settings")
            shot("organize")
            click("#fly-settings .move-flow")
            shot("relocate")
            click("#fly-settings .fly-settings-title button")
            assert run("return m.flows.length===3 && m.spaces[1].flows.length===1 && t===window.active")
            click(row+".flow-settings")
            click("#fly-settings .move-flow")
            click("#fly-settings .confirm-move")
            assert run("return t===window.active && !!q('#fly') && m.spaces[1].flows[1].name==='Development'")
            click(row+".flow-settings")
            click("#fly-settings .move-card")
            click("#fly-settings .move-space")
            click("#fly-settings .field-list:not([hidden]) button:last-child")
            click("#fly-settings .move-row")
            click("#fly-settings .field-list:not([hidden]) button:last-child")
            shot("merge")
            click("#fly-settings .confirm-move")
            print("after",run(verify))
            assert run(verify)==expected
            assert run("return !!q('#fly') && window.active===t && window.originalOrder.every((p,i)=>m.spaces[1].flows[1].tabs[i]===p)")
            print("PASS inactive workspace colors, background flow move, all cards move in order")
            call("Marionette:Quit",flags=["eForceQuit"])
            return
        if "--fly-settings" in sys.argv:
            panel="#fly-settings:popover-open"
            def click(sel):
                x,y=run("const r=q(%s).getBoundingClientRect();return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)]"%json.dumps(sel))
                call("WebDriver:PerformActions",actions=[dict(type="pointer",id="flymouse",parameters={"pointerType":"mouse"},actions=[
                    dict(type="pointerMove",duration=30,x=x,y=y,origin="viewport"),dict(type="pointerDown",button=0),dict(type="pointerUp",button=0)])])
                time.sleep(.2)
            press("F8")
            time.sleep(.5)
            if restore:
                saved=run("""const row=m.flows[1],fly=q('#fly');return [row.name,row.accent,row.context,row.collapsed,fly.dataset.size,fly.style.backgroundColor,fly.style.backgroundImage]""")
                print("restart",saved)
                assert saved[:6]==['Projects','#ff96bc',1,True,'Large','rgb(32, 37, 48)']
                assert 'rgb(49, 64, 96)' in saved[6]
                click("#fly .overview-settings")
                click(panel+" .reset-size")
                assert run("return q('#fly').dataset.size==='Compact'")
                print("PASS restart and overview reset")
                call("Marionette:Quit",flags=["eForceQuit"])
                return
            row="#fly .flow:nth-child(2) "
            click(row+".fold-flow")
            run("window.prev=t;window.oldTop=q('#fly .scene').scrollTop")
            click(row+".flow-settings")
            shot("flow-gear")
            click(panel+" .fly-swatches button:nth-child(4)")
            click(panel+" .flow-context")
            click(panel+" .field-list [data-value='1']")
            if run("return !!q('#fly-settings .confirm-container')"):
                click(panel+" .confirm-container")
            run("""const n=q('#fly-settings form input');n.value='Projects';n.form.requestSubmit()""")
            time.sleep(.35)
            print("edited",run("return [t===window.prev,m.flows[1].name,m.flows[1].collapsed,m.flows[1].accent,m.flows[1].context,q('#fly .scene').scrollTop]"))
            assert run("return t===window.prev && m.flows[1].name==='Projects' && m.flows[1].collapsed && m.flows[1].accent==='#ff96bc' && m.flows[1].context===1 && q('#fly .scene').scrollTop===window.oldTop")
            print("PASS inactive folded row, focus and scroll")
            chord(ctrl,"k")
            run("""const i=q('#palette-query');i.value='projects accent';i.dispatchEvent(new window.Event('input',{bubbles:true}))""")
            chord("\ue007")
            assert run("return q('#fly-settings form input').value==='Projects'")
            chord("\ue00c")
            run("q('#fly').focus()")
            chord("\ue004")
            chord("\ue004")
            assert run("return d.activeElement.classList.contains('overview-settings')"),run("return d.activeElement.className")
            chord("\ue007")
            shot("fly-gear")
            first=run("return q('#fly .tile').getBoundingClientRect().width")
            click(panel+" .preview-sizes button:nth-child(2)")
            assert run("return q('#fly .tile').getBoundingClientRect().width")>first
            click(panel+" .preview-sizes button:nth-child(3)")
            assert run("return q('#fly .tile').getBoundingClientRect().width")>first
            click(panel+" input[type=checkbox]")
            assert run("return q('#fly').style.backgroundImage==='none'")
            click(panel+" input[type=checkbox]")
            run("""for (const [k,v] of [['base','#202530'],['start','#314060']]) {
              const input=q('#fly-color-'+k);input.value=v;input.dispatchEvent(new window.Event('input'));
            }""")
            click(panel+" .fly-settings-title button")
            assert run("return t===window.prev && !q('#fly-settings:popover-open')")
            print("PASS Ctrl+K row targeting, keyboard gear, sizes and gradient")
            call("Marionette:Quit",flags=["eForceQuit"])
            return
        if "--discovery" in sys.argv:
            colors="return [m.activeSpace().surface,m.activeSpace().accent,m.current().accent,d.documentElement.style.getPropertyValue('--card-accent')]"
            expected=['#241d32','#85bcff','#ff96bc','#ff96bc']
            if restore:
                print("restart",run(colors))
                assert run(colors)==expected
                run("m.focusCard(m.flows[1].tabs[0])")
                time.sleep(.5)
                assert run(colors)[-1]=="#85bcff"
                run("const w=m.makeSpace('Plain');w.flows.push(m.make('Other'));m.spaces.push(w);m.insert(m.flows[2].tabs[0],w.flows[0]);m.switchSpace(w)")
                time.sleep(.6)
                assert run(colors)[-1]=="#7af2db" and run("return d.documentElement.style.getPropertyValue('--card-surface')")=="#080e1a"
                run("m.switchSpace(m.spaces[0]);m.focusCard(m.flows[0].tabs[0]);q('#card-settings').click();q('[aria-controls=settings-appearance]').click();q('.color-scopes button:last-child').click();q('.color-description button').click()")
                assert run(colors)[-1]=="#85bcff",run(colors)
                print("PASS inheritance, workspace isolation, restart and reset")
                call("Marionette:Quit",flags=["eForceQuit"])
                return
            def type_text(text):
                call("WebDriver:PerformActions",actions=[dict(type="key",id="keyboard",actions=[
                    dict(type=k,value=c) for c in text for k in ("keyDown","keyUp")])])
                time.sleep(.3)
            def enter(text):
                type_text(text)
                chord("\ue007")
                print("focus",text,run("return [d.activeElement.id,d.activeElement.parentNode.id]"))
            chord(ctrl,"k")
            enter("setting")
            assert run("return d.activeElement.id==='settings-search'")
            type_text("sleep")
            assert run("return q('.setting-match')?.id==='sleep-delay'")
            shot("sleep")
            chord("\ue007")
            chord("\ue014")
            assert run("return q('#sleep-delay [aria-pressed=true]').value==='60'")
            chord(shift,"\ue004")
            chord("\ue004")
            assert run("return d.activeElement.parentNode.id==='sleep-delay'")
            chord(ctrl,"f")
            enter("radius")
            assert run("return d.activeElement.id==='setting-radius'")
            chord("\ue014")
            assert run("return d.activeElement.value==='13'")
            print("PASS keyboard navigation, sleep and radius")
            run("box.hidePopover()")
            chord(ctrl,"k")
            enter("workspace canvas")
            assert run("return d.activeElement.id==='setting-surface'")
            run("""q('#setting-surface').closest('.setting-line').querySelector('.swatches button:nth-child(3)').click();
                q('#setting-accent').closest('.setting-line').querySelector('.swatches button:nth-child(2)').click();
                q('.color-scopes button:last-child').click();
                q('#setting-accent').closest('.setting-line').querySelector('.swatches button:nth-child(4)').click()""")
            assert run(colors)==expected,run(colors)
            shot("flow")
            x,y=run("""window.changes=[];window.addEventListener('CardFlowsChanged',()=>window.changes.push(m.gap));
              const r=q('#setting-gap').getBoundingClientRect();return [Math.round(r.x+r.width*.32),Math.round(r.y+r.height/2)]""")
            def mouse(actions):
                call("WebDriver:PerformActions",actions=[dict(type="pointer",id="drag",parameters={"pointerType":"mouse"},actions=actions)])
            mouse([dict(type="pointerMove",duration=0,x=x,y=y,origin="viewport"),dict(type="pointerDown",button=0),
                dict(type="pointerMove",duration=450,x=x+94,y=y,origin="viewport")])
            time.sleep(.3)
            print("held",run("return [m.gap,q('#setting-gap').value,window.changes]"))
            assert run("return !window.changes.length && m.gap===10 && q('#setting-gap').valueAsNumber>10")
            mouse([dict(type="pointerUp",button=0)])
            time.sleep(.4)
            assert run("return window.changes.length===1 && m.gap>10"),run("return window.changes")
            print("PASS one gap change on release")
            call("Marionette:Quit",flags=["eForceQuit"])
            return
        print("initial",run(view))
        run("q('#card-settings').click()")
        if restore:
            assert run(view)==[22,'Alt+Shift+Y','Alt+Shift+U',900,1700],run(view)
            run("q('[aria-controls=settings-appearance]').click();q('#settings-appearance .reset').click();q('[aria-controls=settings-shortcuts]').click();q('#settings-shortcuts .reset').click();box.hidePopover()")
            time.sleep(.5)
            assert run(view)==[10,'Ctrl+Alt+S','Alt+Shift+Enter',900,1700],run(view)
            print("PASS settings persistence, reset and exact dimensions")
            call("Marionette:Quit",flags=["eForceQuit"])
            return
        shot("general")
        run("""const {dw,dh}=m.cardDimensions(t);m.sizeCard(t,900+dw,1700+dh);q('[aria-controls=settings-appearance]').click();
          for(const [k,v] of Object.entries({gap:22,radius:24,accent:'#ff96bc',surface:'#241d32'})){
            const input=q('#setting-'+k);input.value=v;input.dispatchEvent(new window.Event('input'));
          }""")
        time.sleep(.6)
        shot("appearance")
        print("theme",run(view))
        assert run(view)[3:]==[900,1700]
        assert run("""const p=q('.live-card[data-current]'),s=window.getComputedStyle(p);return s.borderLeftWidth==='11px' && s.borderTopLeftRadius==='35px' && s.outlineColor==='rgb(255, 150, 188)'""")
        run("q('[aria-controls=settings-shortcuts]').click()")
        bind("fly",ctrl,"l")
        assert run("return m.keyLabel('fly')==='Ctrl+Alt+S' && q('#card-options:popover-open')!==null")
        press("Escape")
        bind("fly",alt,shift,"z")
        assert run("return q('.key-status').textContent.includes('Already')")
        press("Escape")
        bind("fly",alt,shift,"y")
        bind("fit",alt,shift,"u")
        bind("search",alt,shift,"j")
        bind("create",alt,shift,"n")
        bind("close",alt,shift,"x")
        bind("undo",alt,shift,"v")
        shot("keys")
        run("box.hidePopover();b.selectedBrowser.focus()")
        chord(ctrl,alt,"s")
        assert run("return !q('#fly')")
        chord(alt,shift,"y")
        assert run("return !!q('#fly')")
        chord(alt,shift,"y")
        chord(alt,shift,"u")
        assert run("return m.isFitted(t)")
        chord(alt,shift,"u")
        chord(alt,shift,"j")
        assert run("return !!q('#card-palette:popover-open')")
        press("Escape")
        time.sleep(.4)
        chord(ctrl,"t")
        assert run("return b.tabs.length===12"),run("return b.tabs.length")
        chord(alt,shift,"n")
        assert run("return b.tabs.length===13")
        press("Escape")
        time.sleep(.5)
        print("PASS conflict detection, custom Fly Mode, maximize, palette and new card")
        chord(alt,shift,"y")
        x,y=run("const r=q('#fly .flow:nth-child(2) .tile').getBoundingClientRect();return [Math.round(r.x+70),Math.round(r.y+60)]")
        call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",parameters={"pointerType":"mouse"},actions=[
            dict(type="pointerMove",duration=40,x=x,y=y,origin="viewport")])])
        time.sleep(.2)
        chord(ctrl,"w")
        assert run("return !q('#close-card').open && b.tabs.length===12")
        chord(alt,shift,"x")
        assert run("return q('#close-card').open")
        run("q('#close-card-confirm').click()")
        time.sleep(.4)
        chord(ctrl,shift,"t")
        assert run("return b.tabs.length===11")
        chord(alt,shift,"v")
        assert run("return b.tabs.length===12 && !!q('#fly')")
        print("PASS remapped close and restore, old shortcuts inactive")
        press("Escape")
        time.sleep(.5)
        call("Marionette:Quit",flags=["eForceQuit"])
        return
    if "--menu" in sys.argv:
        def run(code):
            return js("const m=window.CardFlows,b=window.gBrowser,t=b.selectedTab,d=document,q=s=>d.querySelector(s),box=q('#card-menu:popover-open');"+code)
        header=".live-card[data-current] .card-strip"
        tile="#fly .flow:nth-child(2) .tile"
        def menu(selector):
            x,y=run("const r=q(%s).getBoundingClientRect();return [Math.round(r.left+155),Math.round(r.top+12)]"%json.dumps(selector))
            call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",parameters={"pointerType":"mouse"},actions=[
                dict(type="pointerMove",duration=30,x=x,y=y,origin="viewport"),
                dict(type="pointerDown",button=2),dict(type="pointerUp",button=2)])])
            time.sleep(.2)
            if "browserContainer" in selector:
                assert run("return !box && q('#contentAreaContextMenu').state==='open'")
                press("Escape")
                time.sleep(.3)
                return
            assert run("return !!box"),(selector,x,y,run("return d.elementFromPoint(%s,%s)?.className"% (x,y)))
        def choose(key):
            run("box.querySelector('[data-action=%s]:enabled').click()"%key)
            time.sleep(.35)
        menu(".live-card[data-current] .browserContainer")
        print("PASS native page menu")
        menu(header)
        press("Escape")
        time.sleep(.2)
        assert run("return !box")
        menu(header)
        (ROOT/"menu-check.png").write_bytes(base64.b64decode(call("WebDriver:TakeScreenshot",full=False)["value"]))
        choose("fit")
        assert run("return m.isFitted(t)")
        menu(header)
        choose("fit")
        assert run("return !m.isFitted(t)")
        print("PASS right-click, maximize and restore")
        press("F8")
        time.sleep(.5)
        menu(tile)
        run("window.subject=q(%s).tab;window.original=t"%json.dumps(tile))
        choose("pin")
        assert run("return m.isPinned(window.subject) && t===window.original")
        menu(tile)
        choose("layout")
        choose("dimensions")
        run("const [w,h]=box.querySelectorAll('input'); w.value=1030;h.value=1450;box.querySelector('form').requestSubmit()")
        menu(tile)
        choose("sleep")
        time.sleep(.6)
        assert run("return window.subject.hasAttribute('pending')")
        menu(tile)
        choose("wake")
        time.sleep(.8)
        assert run("return !window.subject.hasAttribute('pending')")
        print("PASS Fly Mode background pin, dimensions, sleep and wake")
        menu(tile)
        choose("settings")
        choose("containers")
        choose("container")
        time.sleep(.7)
        print("container",run("const p=m.flows[1].tabs[0];return [m.context(p),m.isPinned(p),t===window.original,!!q('#fly')]"))
        assert run("window.subject=m.flows[1].tabs[0];return m.context(window.subject)>0 && m.isPinned(window.subject) && t===window.original && !!q('#fly')")
        menu(tile)
        choose("duplicate")
        time.sleep(.8)
        print("copy",run("return m.flows[1].tabs.slice(0,2).map(p=>[p.linkedBrowser.currentURI.spec,m.context(p),m.isPinned(p),m.cardDimensions(p)])"))
        assert run("""const [a,p]=m.flows[1].tabs;window.copy=p;return b.tabs.length===13 && a===window.subject &&
            p.linkedBrowser.currentURI.spec===a.linkedBrowser.currentURI.spec && !m.isPinned(p) &&
            m.context(p)===m.context(a) && m.cardDimensions(p).width===1030 && m.cardDimensions(p).height===1450""")
        print("PASS container and independent duplicate")
        menu(tile)
        choose("group")
        choose("partner")
        run("box.querySelector('form').requestSubmit()")
        time.sleep(.4)
        assert run("return m.group(window.subject)?.pages.length===2 && !!q('#fly')")
        menu("#fly .tile.grouped")
        choose("ungroup")
        assert run("return !m.group(window.subject)")
        menu(tile)
        choose("move")
        choose("destination")
        assert run("return m.flows[0].tabs.includes(window.copy) && !!q('#fly')")
        menu(tile)
        choose("close")
        assert run("return q('#close-card').open")
        press("Escape")
        print("PASS grouping, ungrouping, move and close confirmation")
        time.sleep(.3)
        run("const w=m.makeSpace('Other');w.flows.push(m.make('Work'));m.spaces.push(w);window.moved=q(%s).tab"%json.dumps(tile))
        menu(tile)
        choose("move")
        choose("move-workspace")
        choose("workspace")
        choose("destination")
        time.sleep(.3)
        assert run("return m.spaces[1].flows[0].tabs.includes(window.moved) && !!q('#fly') && t===window.original")
        menu("#fly .tile[aria-selected=true]")
        choose("move")
        choose("move-workspace")
        choose("workspace")
        choose("destination")
        time.sleep(.5)
        assert run("return m.activeSpace()===m.spaces[1] && t===window.original && !q('#fly')")
        print("PASS background and selected workspace moves")
        call("Marionette:Quit",flags=["eForceQuit"])
        return
    if "--close" in sys.argv:
        def run(code):
            return js("const m=window.CardFlows,b=window.gBrowser,t=b.selectedTab,d=document,q=s=>d.querySelector(s),box=q('#close-card');"+code)
        def chord(*keys):
            call("WebDriver:PerformActions",actions=[dict(type="key",id="keyboard",actions=[
                dict(type=k,value=v) for k,vs in [("keyDown",keys),("keyUp",keys[::-1])] for v in vs])])
            time.sleep(.5)
        def hover(selector):
            x,y=run("""const r=q(%s).getBoundingClientRect();return [Math.floor(r.x+r.width/2),Math.floor(r.y+r.height/2)]"""%json.dumps(selector))
            call("WebDriver:PerformActions",actions=[dict(type="pointer",id="hover",parameters={"pointerType":"mouse"},actions=[
                dict(type="pointerMove",duration=50,x=x,y=y,origin="viewport")])])
            time.sleep(.15)
        ctrl,shift="\ue009","\ue008"
        print("close init",state(),run("return [box?.localName,typeof box?.showModal,typeof m?.requestClose]"))
        run("b.selectedBrowser.focus();window.original=t")
        hover(".live-card:not([data-current]) .browserContainer")
        run("window.other=m.hoveredCard();window.otherURL=window.other.linkedBrowser.currentURI.spec")
        chord(ctrl,"w")
        print("dialog",state(),run("return [box.open,t===window.original,window.other!==t]"))
        assert run("return box.open && t===window.original && t!==window.other && b.tabs.length===12")
        (ROOT/"close-check.png").write_bytes(base64.b64decode(call("WebDriver:TakeScreenshot",full=False)["value"]))
        run("box.querySelector('input').click()")
        press("Escape")
        time.sleep(.25)
        assert run("return !box.open && b.tabs.length===12")
        chord(ctrl,"w")
        assert run("return box.open && !box.querySelector('input').checked")
        run("q('#close-card-confirm').click()")
        time.sleep(.45)
        assert run("return t===window.original && !window.other.isConnected && b.tabs.length===11")
        chord(ctrl,shift,"t")
        assert run("return b.tabs.length===12 && t===window.original && [...b.tabs].some(x=>x.linkedBrowser.currentURI.spec===window.otherURL)")
        print("PASS background Ctrl+W, Escape, confirmation and Ctrl+Shift+T")
        press("F8")
        time.sleep(.5)
        hover("#fly header strong")
        chord(ctrl,"w")
        assert run("return !box.open && !!q('#fly') && b.tabs.length===12")
        hover("#fly .flow:nth-child(2) .tile")
        run("window.flyRoot=q('#fly');window.flyScene=q('#fly .scene');window.flyTarget=m.hoveredCard();window.flyURL=window.flyTarget.linkedBrowser.currentURI.spec")
        chord("\ue00a",shift,"z")
        assert run("return window.flyTarget.hasAttribute('pending')")
        chord(ctrl,"w")
        assert run("return box.open && !!q('#fly')")
        run("box.querySelector('input').click();q('#close-card-confirm').click()")
        time.sleep(.45)
        assert run("return q('#fly')===window.flyRoot && q('#fly .scene')===window.flyScene && !window.flyTarget.isConnected && b.tabs.length===11")
        chord(ctrl,shift,"t")
        assert run("return b.tabs.length===12 && q('#fly')===window.flyRoot && q('#fly .scene')===window.flyScene && m.flows[1].tabs.some(x=>x.linkedBrowser.currentURI.spec===window.flyURL)")
        print("PASS empty space, sleeping tile Fly Mode close and undo")
        hover("#fly .tile[aria-selected=true]")
        assert run("return m.hoveredCard()===t")
        chord(ctrl,"w")
        assert run("return q('#fly')===window.flyRoot && !window.original.isConnected && b.tabs.length===11")
        chord(ctrl,shift,"t")
        assert run("return q('#fly .scene')===window.flyScene && b.tabs.length===12")
        print("PASS selected tile Fly Mode close and undo")
        press("Escape")
        time.sleep(.4)
        run("window.flyURL=t.linkedBrowser.currentURI.spec")
        run("for (const x of [...b.tabs]) if(x!==t) b.removeTab(x,{animate:false});b.selectedBrowser.focus()")
        time.sleep(.6)
        hover(".live-card[data-current] .browserContainer")
        assert run("return b.tabs.length===1 && m.hoveredCard()===t")
        chord(ctrl,"w")
        print("last",state())
        assert run("return !box.open && b.tabs.length===1 && t.linkedBrowser.currentURI.scheme==='about'")
        chord(ctrl,shift,"t")
        assert run("return t.linkedBrowser.currentURI.spec===window.flyURL")
        run("q('#card-settings').click();q('#confirm-close-cards').click();q('#card-options').hidePopover();q('.live-card[data-current] .card-close').click()")
        assert run("return box.open")
        print("PASS opt out, last card window protection, undo, re-enable and X")
        call("Marionette:Quit",flags=["eForceQuit"])
        return
    if "--recovery" in sys.argv:
        def run(code):
            return js("const m=window.CardFlows,b=window.gBrowser,t=b.selectedTab,d=document;"+code)
        def undo():
            keys=["\ue009","\ue008","t"]
            call("WebDriver:PerformActions",actions=[dict(type="key",id="keyboard",actions=[
                dict(type=k,value=v) for k,vs in [("keyDown",keys),("keyUp",keys[::-1])] for v in vs])])
            time.sleep(.9)
        run("""const f=m.current(),p=f.tabs[1];window.survivor=t;window.targetURL=p.linkedBrowser.currentURI.spec;
          m.widths.set(p,1760);m.heights.set(p,2130);m.saveWidth(p);
          m.join(p,t,'Recovered pair');const g=m.group(t);g.width=2200;g.height=1500;
          g.weights.set(p,3);m.togglePin(p);m.save();b.removeTab(p,{animate:false});
          const w=m.makeSpace('Other');w.flows.push(m.make('Elsewhere'));m.spaces.push(w);m.switchSpace(w);""")
        time.sleep(.6)
        assert run("return m.activeSpace().name==='Other'")
        undo()
        info=run("""const f=m.spaces[0].flows[0],p=f.tabs[1],g=m.group(p);return [m.activeSpace().name,f.name,f.tabs.indexOf(p),
          p.linkedBrowser.currentURI.spec===window.targetURL,g?.name,g?.pages[0]===window.survivor,
          g?.width,g?.height,g?.weights.get(p),m.widths.get(p),m.heights.get(p),m.isPinned(p)]""")
        print("undo pair",info)
        assert info==['Other','Web',1,True,'Recovered pair',True,2200,1500,3,1760,2130,True]
        run("m.focusCard(m.spaces[0].flows[0].tabs[1])")
        time.sleep(.5)
        run("""m.ungroup(t);m.saveWidth(t);window.position=m.current().tabs.indexOf(t);b.removeTab(t,{animate:false})""")
        time.sleep(.55)
        undo()
        assert run("""const p=m.spaces[0].flows[0].tabs[window.position];return !m.group(p) &&
          m.widths.get(p)===1760 && m.heights.get(p)===2130 && p.linkedBrowser.currentURI.spec===window.targetURL""")
        print("PASS Ctrl+Shift+T across workspaces, dissolved group, pin, pane weights and standalone size")
        run("""b.tabpanels.dispatchEvent(new window.WheelEvent('wheel',{bubbles:true,cancelable:true,altKey:true,deltaY:400,clientX:500,clientY:290}))""")
        time.sleep(.5)
        view="return ['zoom','x','y'].map(k=>m.activeSpace().canvas?.[k])"
        before=run(view)
        run("m.keepView(()=>b.removeTab(t,{animate:false}))")
        time.sleep(.6)
        assert run(view)==before,(before,run(view))
        run("""b.tabpanels.dispatchEvent(new window.WheelEvent('wheel',{bubbles:true,cancelable:true,altKey:true,deltaY:60,clientX:500,clientY:290}))""")
        time.sleep(.5)
        after=run(view)
        assert after!=before,(after,before)
        undo()
        assert run(view)==after,(after,run(view))
        print("PASS preserved canvas zoom and offset",before,after)
        # The default grid wraps. Use a scrollable row for the horizontal pan check.
        run("""Services.prefs.setStringPref('cardbrowser.fly.appearance',JSON.stringify({layout:'Rows',size:'Standard'}));
          for (let i=0;i<5;i++) m.flows.push(m.make('Extra '+i));
          m.insert(m.flows[2].tabs[0],m.flows[1]);m.insert(m.flows[2].tabs[0],m.flows[1]);m.save();""")
        press("F8")
        time.sleep(.6)
        run("""const scene=d.querySelector('#fly .scene');scene.scrollTop=0;
            scene.dispatchEvent(new window.WheelEvent('wheel',{bubbles:true,cancelable:true,altKey:true,deltaY:90}))""")
        assert run("return d.querySelector('#fly .scene').scrollTop===90")
        y,overflow=run("""const row=d.querySelector('#fly .flow:nth-child(2) .row'),r=row.getBoundingClientRect();
          return [Math.round(r.top+r.height/2),row.scrollWidth-row.clientWidth]""")
        assert overflow>=140,(y,overflow)
        call("WebDriver:PerformActions",actions=[dict(type="key",id="keyboard",actions=[dict(type="keyDown",value="\ue00a")])])
        call("WebDriver:PerformActions",actions=[dict(type="pointer",id="pan",parameters={"pointerType":"mouse"},actions=[
            dict(type="pointerMove",duration=0,x=590,y=y,origin="viewport"),dict(type="pointerDown",button=0),
            dict(type="pointerMove",duration=180,x=450,y=y-140,origin="viewport"),dict(type="pointerUp",button=0)])])
        call("WebDriver:PerformActions",actions=[dict(type="key",id="keyboard",actions=[dict(type="keyUp",value="\ue00a")])])
        time.sleep(.4)
        delta=run("return d.querySelector('#fly .scene')?.scrollTop")
        assert delta==90,delta
        offsets="return [d.querySelector('#fly .scene')?.scrollTop,d.querySelector('#fly .flow:nth-child(2) .row')?.scrollLeft]"
        assert run(offsets)==[90,140],run(offsets)
        run("m.keepView(()=>b.removeTab(m.flows[1].tabs[2],{animate:false}))")
        time.sleep(.5)
        assert run(offsets)==[90,140],run(offsets)
        undo()
        assert run(offsets)==[90,140],run(offsets)
        print("PASS Fly Mode wheel, horizontal-only drag and retained offsets")
        call("Marionette:Quit",flags=["eForceQuit"])
        return
    if "--palette" in sys.argv:
        def run(code):
            return js("const m=window.CardFlows,b=window.gBrowser,t=b.selectedTab,d=document,q=s=>d.querySelector(s);"+code)
        if restore:
            run("q('#card-settings').click()")
            assert run("return q('#sleep-delay [aria-pressed=true]').value==='5' && !q('#space-pan')")
            assert run("return q('#keep-pinned-awake').checked && m.keepPinnedAwake()")
            print("PASS sleep delay, pinned preference and no Space control after browser restart")
            call("Marionette:Quit",flags=["eForceQuit"])
            return
        def palette():
            call("WebDriver:PerformActions",actions=[dict(type="key",id="keyboard",actions=[
                dict(type=k,value=v) for k,vs in [("keyDown",["\ue009","k"]),("keyUp",["k","\ue009"])] for v in vs])])
            time.sleep(.25)
            assert state()[-1]=="palette-query",state()
        def type_query(value):
            for c in value: press(c)
            time.sleep(.35)
        def results():
            return run("return [...d.querySelectorAll('.palette-result')].map(x=>[x.dataset.kind,x.innerText])")
        def shot(name):
            (profile/(name+".png")).write_bytes(base64.b64decode(call("WebDriver:TakeScreenshot",full=False)["value"]))
        palette()
        assert len([r for r in results() if r[0]=='Card'])==12,results()
        press("ArrowDown")
        assert run("return q('#palette-query').getAttribute('aria-activedescendant')==='palette-option-1'")
        press("Escape")
        assert state()[:2]==[12,0]
        run("""window.testTarget=b.visibleTabs[1];window.originalBrowser=window.testTarget.linkedBrowser;
          m.join(t,window.testTarget,'Project notes');
          const lab=m.makeSpace('Lab');lab.flows.push(m.make('Research'));
          m.spaces.push(lab);m.switchSpace(lab);""")
        time.sleep(.5)
        run("""m.spaces[0].flows[0].collapsed=true;m.save();b.selectedBrowser.focus();
          const {PlacesUtils:p}=ChromeUtils.importESModule("resource://gre/modules/PlacesUtils.sys.mjs");
          const base=window.originalBrowser.currentURI.prePath;
          Promise.all([p.bookmarks.insert({parentGuid:p.bookmarks.unfiledGuid,url:base+'/saved',title:'Library fixture bookmark'}),
            p.history.insert({url:base+'/old',title:'Library fixture history',visits:[{date:new Date()}]})])
            .then(()=>window.fixture=true,e=>window.fixture=String(e));""")
        time.sleep(.5)
        print("library fixture",run("return window.fixture"))
        palette()
        type_query("home web project "+str(run("return window.originalBrowser.currentURI.port"))+"/1")
        print("group result",ascii(results()))
        assert sum(r[0]=="Card" for r in results())==1 and results()[0][0]=="Card"
        press("Enter")
        time.sleep(.6)
        assert run("""return t===window.testTarget && t.linkedBrowser===window.originalBrowser &&
          m.activeSpace().name==='Home' && !m.current().collapsed && m.group(t).active===t &&
          b.visibleTabs.length===13 && d.getElementById(t.linkedPanel).hasAttribute('data-current')"""),state()
        print("PASS jump to inactive pane in collapsed flow in another workspace")
        palette()
        shot("palette-check")
        type_query("library fixture")
        for _ in range(20):
            if len(results())>=3: break
            time.sleep(.1)
        print("places",ascii(results()))
        assert {r[0] for r in results()}=={"Bookmark","History","Web"}
        run("q('.palette-result[data-kind=Bookmark]').click()")
        time.sleep(.7)
        assert run("return t.linkedBrowser.currentURI.spec.endsWith('/saved') && b.visibleTabs.length===14")
        palette()
        type_query(">pin")
        assert results()[0][0]=="Command"
        press("Enter")
        time.sleep(.3)
        assert run("window.savedPin=t;return m.isPinned(t)")
        press("F8")
        time.sleep(.5)
        palette()
        press("Escape")
        assert state()[2] is not None and not run("return q('#card-palette').matches(':popover-open')")
        palette()
        type_query("lab research")
        press("Enter")
        time.sleep(.6)
        assert run("return m.activeSpace().name==='Lab' && !q('#fly') && b.visibleTabs.length===14")
        print("PASS history, bookmark, command, Escape and Fly Mode jump")
        palette()
        type_query("orchidtest")
        run("""window.originalAdd=b.addWebTab;
          b.addWebTab=(url,options)=>{
            window.searchRoute=[/^https?:/.test(url),url.includes('orchidtest')||!!options.postData,options.userContextId];
            return t;
          };""")
        call("WebDriver:PerformActions",actions=[dict(type="key",id="keyboard",actions=[
            dict(type=k,value=v) for k,vs in [("keyDown",["\ue009","\ue007"]),("keyUp",["\ue007","\ue009"])] for v in vs])])
        for _ in range(50):
            time.sleep(.1)
            if run("return window.searchRoute"): break
        route=run("b.addWebTab=window.originalAdd;return window.searchRoute")
        assert route==[True,True,0],route
        print("PASS web search submission without external navigation")
        run("""q('#card-settings').click();""")
        time.sleep(.25)
        assert run("return q('#sleep-delay [aria-pressed=true]').value==='30'")
        run("""q('#sleep-delay [value="5"]').click();q('#card-options').hidePopover();q('#card-settings').click()""")
        assert run("return q('#sleep-delay [aria-pressed=true]').value==='5'")
        run("q('#card-options').hidePopover();m.sleepInactive().then(n=>window.autoCount=n,e=>window.autoCount=String(e))")
        time.sleep(.3)
        assert run("return window.autoCount")==0,run("return window.autoCount")
        run("""m.sleepInactive(false,Date.now()+6*60000).then(n=>window.idleCount=n,e=>window.idleCount=String(e))""")
        time.sleep(.5)
        assert run("return window.idleCount")==1,run("return window.idleCount")
        print("PASS 5-minute setting and simulated 6-minute idle sweep")
        palette()
        type_query(">sleep")
        press("Enter")
        time.sleep(2)
        slept=run("""return [q('#sleep-result').textContent,m.members(window.testTarget).every(x=>x.hasAttribute('pending')&&!x.linkedPanel),
          b.visibleTabs.filter(x=>x.hasAttribute('pending')).length,
          m.isPinned(window.savedPin)&&window.savedPin.hasAttribute('pending')&&!window.savedPin.linkedPanel]""")
        print("sleep",ascii(slept))
        assert slept[1] and slept[3] and slept[2]>2
        palette()
        type_query("project notes")
        press("\ue004")
        assert run("return q('.palette-filters [aria-pressed=true]').textContent")=="Cards"
        press("\ue004")
        assert run("return q('.palette-filters [aria-pressed=true]').textContent")=="Commands"
        call("WebDriver:PerformActions",actions=[dict(type="key",id="keyboard",actions=[
            dict(type=k,value=v) for k,vs in [("keyDown",["\ue008","\ue004"]),("keyUp",["\ue004","\ue008"])] for v in vs])])
        print("sleeping group",ascii(results()))
        assert results()[0][0]=="Split card" and run("return m.members(window.testTarget).every(x=>!x.linkedPanel)")
        press("Enter")
        time.sleep(1.5)
        awake=run("""return [t===window.testTarget,m.members(t).every(x=>m.mounted(x)&&x.linkedPanel&&!x.hasAttribute('pending')),
           b.visibleTabs.length,b.visibleTabs.filter(x=>x.hasAttribute('pending')).length,t.linkedBrowser.currentURI.spec]""")
        print("wake",awake)
        assert awake[:3]==[True,True,14] and awake[3]>0 and awake[4].endswith('/1')
        print("PASS sleeping cards, scope cycling and group wake")
        run("""m.sleepInactive(true).then(n=>window.protectedCount=n)""")
        time.sleep(.5)
        assert run("return window.protectedCount===0 && m.members(t).every(x=>m.mounted(x))")
        print("PASS visible panes stay live")
        run("""window.pane=t;q('.live-card[data-current] .card-tools').click();q('.sleep-page').click()""")
        time.sleep(1)
        print("pane sleep",ascii(run("return [q('#sleep-result').textContent,t.label,window.pane.hasAttribute('pending'),!!q('.sleep-card')]")))
        assert run("""return t!==window.pane && m.members(t).includes(window.pane) && !window.pane.linkedPanel &&
          m.mounted(t) && q('.sleep-card').cardTab===window.pane &&
          window.getComputedStyle(q('.live-card[data-current]')).outlineStyle==='solid'""")
        shot("pane-sleep-check")
        run("q('.sleep-card').click()")
        time.sleep(1)
        assert run("return t===window.pane && m.members(t).every(x=>m.mounted(x))")
        print("PASS sleep one group pane and wake it")
        def zoom_to_neighbors():
            # The first wheel step exits a fitted page. The next one zooms
            # the canvas to about 45%, where neighboring pages stay live.
            if run("return m.isFitted(t)"):
                run("m.toggleFit()")
                time.sleep(.35)
            run("""b.tabpanels.parentElement.dispatchEvent(new window.WheelEvent('wheel',
              {altKey:true,deltaY:900,clientX:600,clientY:320,bubbles:true,cancelable:true}))""")
            time.sleep(.5)
            zoom=run("return m.camera().zoom")
            assert .35 <= zoom < .5, zoom
        zoom_to_neighbors()
        shot("sleep-check")
        print("sleepers",run("return [d.querySelectorAll('.sleep-card').length,b.visibleTabs.filter(x=>x.hasAttribute('pending')).length]"))
        assert run("return !!q('.sleep-card') && b.visibleTabs.filter(x=>x.hasAttribute('pending')).length") == slept[2]-2
        run("window.waking=q('.sleep-card').cardTab;q('.sleep-card').click()")
        time.sleep(.8)
        assert run("return t===window.waking && m.mounted(t) && b.visibleTabs.filter(x=>x.hasAttribute('pending')).length") == slept[2]-3
        print("PASS Alt zoom, passive sleepers and click to wake")
        def hover(expr):
            x,y=run("const node="+expr+";node.scrollIntoView({block:'nearest'});const r=node.getBoundingClientRect();return [Math.floor(r.x+r.width/2),Math.floor(r.y+r.height/2)]")
            call("WebDriver:PerformActions",actions=[dict(type="pointer",id="hover",parameters={"pointerType":"mouse"},actions=[
                dict(type="pointerMove",duration=50,x=x,y=y,origin="viewport")])])
            time.sleep(.15)
            print("hover",x,y,run("return b.visibleTabs.indexOf(m.hoveredCard())"))
        def toggle():
            call("WebDriver:PerformActions",actions=[dict(type="key",id="keyboard",actions=[
                dict(type=k,value=v) for k,vs in [("keyDown",["\ue00a","\ue008","z"]),("keyUp",["z","\ue008","\ue00a"])] for v in vs])])
            time.sleep(.85)
        # The hover test below needs a visible pinned card. New pins default
        # to the sidebar, which restores the old camera when leaving Page.
        run("window.single=t;b.selectedBrowser.focus();m.togglePin(t);m.cardGroups.setPinVisible(t,true)")
        zoom_to_neighbors()
        hover("[...d.querySelectorAll('.sleep-card')].find(n=>{const r=n.getBoundingClientRect();return r.x+r.width/2>0 && r.x+r.width/2<window.innerWidth && r.y+r.height/2>60 && r.y+r.height/2<window.innerHeight})")
        run("window.hoverTarget=m.hoveredCard()")
        toggle()
        assert run("return t===window.single && m.mounted(window.hoverTarget)")
        toggle()
        assert run("return t===window.single && !window.hoverTarget.linkedPanel")
        print("PASS background canvas wake and resleep without selecting")
        hover("q('.live-card[data-current] .browserContainer')")
        toggle()
        print("shortcut",ascii(run("return [q('#sleep-result').textContent,window.single.hasAttribute('pending')]")))
        assert run("return t!==window.single && window.single.hasAttribute('pending') && !window.single.linkedPanel")
        assert run("return m.isPinned(window.single)")
        print("PASS Alt+Shift+Z sleeps pinned page")
        press("F8")
        time.sleep(.55)
        assert run("return !!q('#fly .asleep .sleep-face')")
        hover("[...d.querySelectorAll('#fly .tile')].find(c=>c.tab===window.single)")
        toggle()
        assert run("return t!==window.single && window.single.linkedPanel && !!q('#fly') && !q('#fly .tile:hover .asleep')")
        toggle()
        assert run("return t!==window.single && !window.single.linkedPanel && !!q('#fly .tile:hover .asleep')")
        toggle()
        hover("[...d.querySelectorAll('#fly .tile')].find(c=>c.tab===t)")
        run("window.oldSelected=t")
        toggle()
        assert run("return window.oldSelected!==t && !!q('#fly') && window.oldSelected.hasAttribute('pending')")
        hover("q('#fly .grouped')")
        run("window.pair=m.members(q('#fly .grouped').tab)")
        if run("return window.pair.some(p=>p.linkedPanel)"): toggle()
        print("group sleep",ascii(run("return [window.pair.map(p=>!!p.linkedPanel),q('#sleep-result').textContent,q('#fly .grouped').innerText]")))
        assert run("return window.pair.length===2 && window.pair.every(p=>!p.linkedPanel) && !!q('#fly .grouped .asleep')")
        toggle()
        assert run("return window.pair.every(p=>p.linkedPanel && !p.hasAttribute('pending')) && !q('#fly .grouped .asleep')")
        print("PASS Fly Mode sleeps and wakes both grouped panes")
        print("PASS Fly Mode stays open for pinned wake, sleep and active selection switch")
        press("Escape")
        time.sleep(.4)
        run("m.focusCard(t);window.formTab=t")
        time.sleep(.5)
        handle=run("return ChromeUtils.importESModule('chrome://remote/content/shared/NavigableManager.sys.mjs').NavigableManager.getIdForBrowser(b.selectedBrowser)")
        call("Marionette:SetContext",value="content")
        call("WebDriver:SwitchToWindow",handle=handle)
        js("""window.addEventListener('beforeunload',()=>{});const field=document.createElement('input');field.id='unsaved';field.name='draft';document.body.prepend(field);field.focus()""")
        press("a")
        print("draft",js("return [document.URL,document.getElementById('unsaved').value]"))
        time.sleep(1)
        call("Marionette:SetContext",value="chrome")
        print("session",run("return [t.linkedBrowser.currentURI.spec,!!JSON.parse(ChromeUtils.importESModule('moz-src:///browser/components/sessionstore/SessionStore.sys.mjs').SessionStore.getTabState(t)).formdata]"))
        hover("q('.live-card[data-current] .browserContainer')")
        toggle()
        print("form",ascii(run("return q('#sleep-result').textContent")))
        assert run("return t===window.formTab && q('#sleep-result').textContent.includes('Unsaved form data')")
        toggle()
        assert run("return t!==window.formTab && !window.formTab.linkedPanel")
        print("PASS protected form and deliberate second press")
        palette()
        type_query("a b")
        assert run("return q('#palette-query').value==='a b'")
        print("PASS Fly Mode sleep indicator and Space typing")
        press("Escape")
        run("q('#card-settings').click();q('#keep-pinned-awake').click()")
        assert run("return m.keepPinnedAwake()")
        call("Marionette:Quit",flags=["eForceQuit"])
        return
    if "--spaces" in sys.argv:
        def run(code):
            return js("const m=window.CardFlows,b=window.gBrowser,t=b.selectedTab,d=document,q=s=>d.querySelector(s);"+code)
        def click(sel):
            run("q("+json.dumps(sel)+").click()")
            time.sleep(.25)
        def tap(sel,i=0):
            x,y=run("""const node=d.querySelectorAll(%s)[%s];node.scrollIntoView({block:'nearest'});
              const r=node.getBoundingClientRect();return [Math.floor(r.x+r.width/2),Math.floor(r.y+r.height/2)]"""%(json.dumps(sel),i))
            call("WebDriver:PerformActions",actions=[dict(type="pointer",id="picker",parameters={"pointerType":"mouse"},actions=[
                dict(type="pointerMove",duration=0,x=x,y=y,origin="viewport"),dict(type="pointerDown",button=0),dict(type="pointerUp",button=0)])])
            time.sleep(.25)
        def chord(*keys):
            call("WebDriver:PerformActions",actions=[dict(type="key",id="keyboard",actions=[
                dict(type=k,value=v) for k,vs in [("keyDown",keys),("keyUp",keys[::-1])] for v in vs])])
            time.sleep(.45)
        def capture(name):
            (ROOT/(name+".png")).write_bytes(base64.b64decode(call("WebDriver:TakeScreenshot",full=False)["value"]))
        def errors():
            return js("return Array.from(Services.console.getMessageArray()).filter(m=>/workspaces|flows.js|card-tools|live-cards|fly-mode/.test(m.message)).map(m=>m.message).slice(-5)")
        def info():
            return run("return [m.activeSpace().name,m.spaces.length,m.context(t),m.newContext(),m.rows().length,t.linkedBrowser.clientWidth,t.linkedBrowser.clientHeight]")
        print("spaces",errors(),info())
        if restore:
            assert info()[:5]==["Home",2,2,1,3] and info()[5:]==[900,1700],info()
            assert run("return m.flows[1].context===2 && m.spaces[1].flows[0].tabs.length===1")
            print("PASS restored workspace, identity and size")
            start=run("return q('#new-card').getBoundingClientRect().x")
            click("#workspace-switch")
            capture("spaces-polish")
            assert run("return !q('#workspace-menu .move-flow')")
            press("Escape")
            time.sleep(.3)
            press("F8")
            time.sleep(.45)
            click("#fly .flow-settings")
            click(".move-flow")
            assert run("return q('.move-summary strong').textContent==='Web' && q('.confirm-move').textContent.includes('Lab')")
            capture("flow-move")
            click(".confirm-move")
            assert info()[:5]==["Lab",2,2,0,2],info()
            run("m.moveCard(t,m.spaces[0].flows[0])")
            time.sleep(.4)
            assert info()[:5]==["Home",2,2,2,2],info()
            assert start==run("return q('#new-card').getBoundingClientRect().x")
            print("PASS moving flow and card without changing sign-in")
        else:
            chord("\ue009","\ue00a","s")
            assert state()[2]=="fly-card-0",state()
            press("ArrowRight")
            call("WebDriver:SetWindowRect",width=1050,height=750)
            time.sleep(.45)
            assert state()[2]=="fly-card-1",state()
            call("WebDriver:SetWindowRect",width=1440,height=960)
            time.sleep(.45)
            assert state()[2]=="fly-card-1",state()
            chord("\ue009","\ue00a","s")
            assert state()[2] is None and state()[1]==0,state()
            initial=info()[5:]
            chord("\ue00a","\ue008","\ue007")
            assert run("return b.tabpanels.hasAttribute('data-maximized')") and info()[5]>initial[0],info()
            chord("\ue00a","\ue008","\ue007")
            assert info()[5:]==initial and not run("return b.tabpanels.hasAttribute('data-maximized')")
            print("PASS Fly Mode shortcut, resize selection, keyboard fit and restore")
            tap("#workspace-switch")
            (ROOT/"workspace-check.png").write_bytes(base64.b64decode(call("WebDriver:TakeScreenshot",full=False)["value"]))
            tap(".workspace-settings")
            tap(".flow-context",1)
            tap('.field-list:not([hidden]) button[data-value="1"]')
            if run("return !!q('#workspace-menu .confirm-container')"):
                tap("#workspace-menu .confirm-container")
            press("Escape")
            time.sleep(.2)
            press("Escape")
            time.sleep(.2)
            tap("#workspace-switch")
            tap(".workspace-settings")
            assert run("return d.querySelectorAll('.flow-context')[1].textContent===m.contextName(1) && m.flows[1].context===1")
            tap("#space-context")
            tap('.field-list:not([hidden]) button[data-value="1"]')
            if run("return !!q('#workspace-menu .confirm-container')"):
                tap("#workspace-menu .confirm-container")
            tap(".flow-context",1)
            capture("flow-default-check")
            tap('.field-list:not([hidden]) button[data-value="2"]')
            if run("return !!q('#workspace-menu .confirm-container')"):
                tap("#workspace-menu .confirm-container")
            press("Escape")
            time.sleep(.2)
            press("Escape")
            time.sleep(.2)
            assert run("return m.flows[1].context===2 && m.newContext()===1")
            print("PASS pointer selection and reopening Development defaults")
            call("WebDriver:PerformActions",actions=[dict(type="key",id="keyboard",actions=[
              dict(type=k,value=v) for k,vs in [("keyDown",["\ue009","t"]),("keyUp",["t","\ue009"])] for v in vs])])
            time.sleep(.75)
            print("Ctrl+T",info(),errors())
            assert info()[2]==1
            click("#card-destination")
            click("#card-destinations button:nth-child(2)")
            print("changed default",info(),errors())
            assert info()[2:4]==[2,2]
            press("Escape")
            time.sleep(.4)
            assert state()[:2]==[12,0],state()
            call("Marionette:SetContext",value="content")
            assert js("document.cookie='spaceTest=original; Path=/';return document.cookie.includes('spaceTest=original')")
            original_handles=set(call("WebDriver:GetWindowHandles"))
            call("Marionette:SetContext",value="chrome")
            click(".live-card[data-current] .card-tools")
            capture("dimensions-polish")
            assert run("const f=q('#page-tools form');return new Set([...f.elements].map(e=>e.getBoundingClientRect().bottom)).size===1")
            click("#page-tools summary")
            capture("container-polish")
            click('#page-tools .reopen[data-context="2"]')
            time.sleep(.8)
            print("reopened",info(),errors())
            assert info()[2]==2 and state()[0]==12
            click(".live-card[data-current] .card-tools")
            assert run("return q('#page-context').textContent===m.contextName(2) && q('#page-context').textContent!=='No container'")
            run("q('#page-tools').hidePopover()")
            call("Marionette:SetContext",value="content")
            handle,=set(call("WebDriver:GetWindowHandles"))-original_handles
            call("WebDriver:SwitchToWindow",handle=handle)
            assert js("return location.hostname==='127.0.0.1' && !document.cookie.includes('spaceTest=original')")
            call("Marionette:SetContext",value="chrome")
            print("PASS isolated cookie on the same website")
            for kind,dx,dy in [("bottom",0,-160),("corner",90,-80),("bottom",0,234)]:
                x,y=run("const r=q('.live-card[data-current] ."+kind+"-grip').getBoundingClientRect();return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)]")
                before=info()[5:]
                call("WebDriver:PerformActions",actions=[dict(type="pointer",id="size",parameters={"pointerType":"mouse"},actions=[
                    dict(type="pointerMove",duration=0,x=x,y=y,origin="viewport"),dict(type="pointerDown",button=0),
                    dict(type="pointerMove",duration=200,x=x+dx,y=y+dy,origin="viewport"),dict(type="pointerUp",button=0)])])
                time.sleep(.4)
                assert info()[5:]==[before[0]+dx,before[1]+(240 if dy==234 else dy)],info()
            assert run("return t.linkedBrowser.clientHeight===m.rows()[0].tabs[1].linkedBrowser.clientHeight")
            print("PASS neighboring edge snap")
            print("PASS bottom and corner resize")
            click(".live-card[data-current] .card-tools")
            run("const f=q('#page-tools form');f.elements[0].value=900;f.elements[1].value=1700;f.requestSubmit()")
            time.sleep(.6)
            print("resized",info(),errors())
            assert info()[5:]==[900,1700],info()
            run("""const browser=t.linkedBrowser;
              m.screenshotRegion(browser,false).then(r=>ChromeUtils.importESModule('moz-src:///browser/components/screenshots/ScreenshotsUtils.sys.mjs').ScreenshotsUtils.createCanvas(r,browser))
              .then(c=>window.captureSize=[c.width,c.height]).catch(e=>window.captureSize=String(e))""")
            time.sleep(1)
            print("capture",run("return window.captureSize"),errors())
            assert run("return window.captureSize")==[900,1700]
            run("""const browser=t.linkedBrowser;
              m.screenshotRegion(browser,true).then(r=>ChromeUtils.importESModule('moz-src:///browser/components/screenshots/ScreenshotsUtils.sys.mjs').ScreenshotsUtils.createCanvas(r,browser))
              .then(async c=>window.fullSize=[c.width,c.height,(await c.convertToBlob()).size]).catch(e=>window.fullSize=String(e))""")
            for _ in range(50):
                time.sleep(.1)
                full=run("return window.fullSize")
                if full: break
            print("full capture",full)
            assert full[0]==900 and full[1]>1700 and full[2]>1000
            run("b.tabpanels.dispatchEvent(new window.WheelEvent('wheel',{bubbles:true,cancelable:true,altKey:true,deltaY:Math.log(1/.36)/.0018,clientX:310,clientY:220}))")
            time.sleep(.6)
            check=run("""const rect=t=>d.getElementById(t.linkedPanel).getBoundingClientRect();
              const [first,second]=m.rows(),a=rect(first.tabs[0]),c=rect(first.tabs[1]),n=rect(second.tabs[0]);
              return [a.y,c.y,a.bottom,n.y,c.bottom]""")
            print("tall row",check)
            assert abs(check[0]-check[1])<1 and abs(check[2]-check[3])<1 and check[4]<check[2]-100
            click("#workspace-switch")
            run("const f=q('#workspace-menu form');f.elements[0].value='Lab';f.requestSubmit()")
            time.sleep(.7)
            print("Lab",info(),errors())
            assert info()[:5]==["Lab",2,0,0,1]
            click("#workspace-switch")
            click(".space-link")
            print("back",info(),errors())
            assert info()[:5]==["Home",2,2,1,3]
            assert abs(float(run("return b.tabpanels.style.getPropertyValue('--canvas-scale')"))-.36)<.001
            print("PASS workspace, defaults, override and capture")
        call("Marionette:Quit",flags=["eForceQuit"])
        return
    print("flows",flows())
    if "--zoom-burst" in sys.argv:
        from canvas_perf import zoom_burst
        zoom_burst(js)
        call("Marionette:Quit",flags=["eForceQuit"])
        return
    assert js("return document.getElementById('tabbrowser-tabs').getBoundingClientRect().width===0")
    if restore:
        if "--groups" in sys.argv:
            time.sleep(.7)
            print("group restore",state(),flows())
            assert js("""const m=window.CardFlows,t=window.gBrowser.selectedTab,g=m.group(t);
              return g?.name==='Research' && g.pages.length===2 && g.active===t && m.isPinned(t) &&
                g.weights.get(t)>1.15 && g.width>window.gBrowser.tabpanels.clientWidth &&
                document.querySelectorAll('.live-card[data-pane]').length===2""")
            js("document.querySelector('.card-strip:not([hidden]) .group-badge:not([hidden])').click()")
            time.sleep(.25)
            js("document.querySelector('#card-group-menu .ungroup').click()")
            time.sleep(.5)
            assert js("return !document.querySelector('.live-card[data-pane]') && window.gBrowser.visibleTabs.length===12")
            print("PASS grouped session restore, pin and ungroup")
            call("Marionette:Quit",flags=["eForceQuit"])
            return
        if "--polish" in sys.argv:
            saved=js("""const m=window.CardFlows;
              return [m.widths.get(window.gBrowser.selectedTab),m.flows[1].collapsed,
                document.querySelectorAll('#pins-sidebar .pins-grid button').length,
                Services.prefs.getBoolPref('cardbrowser.snap',false)]""")
            print("restored card options",saved)
            assert saved==["window",True,1,True]
            call("Marionette:Quit",flags=["eForceQuit"])
            return
        assert flows()==[["Notes",[9,12]],["Web",[0,1,2,3]],["Development",[4,5,6,7,8]],["Explore",[10,11]]]
        print("PASS session restore")
        assert state()[1]==10
        assert js("return document.querySelectorAll('.live-card .card-align').length")>0
        def restored_layout():
            return js("""return window.gBrowser.visibleTabs.slice(4,6).map(t=>{
              const p=document.getElementById(t.linkedPanel);
              return [p.offsetWidth,Math.round(p.getBoundingClientRect().left-window.gBrowser.tabpanels.getBoundingClientRect().left)]
            })""")
        def up():
            keys=["\ue00a","\ue008","\ue013"]
            call("WebDriver:PerformActions",actions=[dict(type="key",id="keyboard",actions=[
              dict(type=kind,value=k) for kind,seq in [("keyDown",keys),("keyUp",keys[::-1])] for k in seq])])
            time.sleep(.5)
        up()
        print("restored geometry",state(),restored_layout())
        assert state()[1]==5 and restored_layout()==[[325,-90],[355,235]]
        up()
        assert state()[1]==0
        print("PASS saved widths, pan and remembered selections")
        call("Marionette:Quit",flags=["eForceQuit"])
        return
    if "--diagnostics" in sys.argv:
        def shortcut(key):
            keys=["\ue009","\ue008",key]
            call("WebDriver:PerformActions",actions=[dict(type="key",id="keyboard",actions=[
                dict(type=kind,value=k) for kind,seq in [("keyDown",keys),("keyUp",keys[::-1])] for k in seq])])
        def diag(script):
            return js("const w=Services.wm.getMostRecentWindow('CardBrowser:Diagnostics'),d=w?.document;"+script)
        def errors():
            return js("return Services.console.getMessageArray().filter(m=>/card-diagnostics|fly-mode|live-cards/i.test(m.message)).map(m=>m.message).slice(-4)")
        shortcut("\ue039")
        time.sleep(1.4)
        print("diagnostics",diag("return [!!w,!!window.CardFlows.diagnostics,d?.getElementById('mode')?.textContent,d?.getElementById('budget')?.textContent]"),errors())
        assert diag("return !!window.CardFlows.diagnostics")
        print("window",diag("return [w.innerWidth,w.innerHeight,d.getElementById('plot').clientWidth,d.getElementById('record').getBoundingClientRect().bottom]"))
        assert diag("return d.getElementById('plot').clientWidth>200 && d.getElementById('record').getBoundingClientRect().bottom<w.innerHeight")
        diag("d.getElementById('record').click()")
        time.sleep(.4)
        press("F8")
        time.sleep(.5)
        shortcut("\ue038")
        time.sleep(.2)
        js("""const el=document.querySelector('#fly-card-5 .preview'),r=el.getBoundingClientRect();
          el.dispatchEvent(new window.WheelEvent('wheel',{bubbles:true,cancelable:true,altKey:true,deltaY:-100,clientX:r.x+100,clientY:r.y+60}))""")
        time.sleep(1)
        print("after",state(),errors())
        assert js("return +window.gBrowser.tabpanels.style.getPropertyValue('--canvas-scale')")==.1
        call("WebDriver:PerformActions",actions=[dict(type="key",id="keyboard",actions=[dict(type="keyDown",value="\ue00a")])])
        call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",parameters={"pointerType":"mouse"},actions=[
            dict(type="pointerMove",duration=0,x=420,y=380,origin="viewport"),dict(type="pointerDown",button=0),
            dict(type="pointerMove",duration=600,x=740,y=440,origin="viewport"),dict(type="pointerUp",button=0)])])
        call("WebDriver:PerformActions",actions=[dict(type="key",id="keyboard",actions=[dict(type="keyUp",value="\ue00a")])])
        time.sleep(.4)
        js("""window.gBrowser.tabpanels.dispatchEvent(new window.WheelEvent('wheel',
            {bubbles:true,cancelable:true,altKey:true,deltaY:100,clientX:300,clientY:380}))""")
        time.sleep(.4)
        assert state()[2]=="fly-card-5",state()
        diag("d.getElementById('record').click()")
        time.sleep(.7)
        print("saved",diag("return d.getElementById('notice').textContent"),errors())
        dest=next((profile/"CardDiagnostics").glob("*.json"))
        data=json.loads(dest.read_text(encoding="utf-8"))
        names=[e["name"] for e in data["events"]]
        print(names,len(data["samples"]))
        assert "marker" in names and "fly-to-canvas" in names and "stop" in names
        assert any(s["callbackGaps"] for s in data["samples"])
        assert any(s["updates"] and s["inputs"] for s in data["samples"])
        assert all(len(s["inputTimes"])==s["inputs"] for s in data["samples"])
        assert any(s["presented"] for s in data["samples"])
        assert "fly-ready" in names and "canvas-to-fly" in names and "pan-end" in names
        assert "https://" not in str(data)
        diag("w.close()")
        time.sleep(.3)
        assert not js("return !!window.CardFlows.diagnostics")
        print("PASS diagnostics")
        call("Marionette:Quit",flags=["eForceQuit"])
        return
    if "--perf" in sys.argv:
        from canvas_perf import measure
        measure(js,call,press)
        call("Marionette:Quit",flags=["eForceQuit"])
        return
    print(js("return window.gBrowser.visibleTabs.map(t=>t.label)"))
    print("initial",state())
    js("window.flySelections = 0; window.gBrowser.tabContainer.addEventListener('TabSelect',()=>window.flySelections++);")
    press("F8")
    time.sleep(3)
    print("overview",state())
    assert state()[:3] == [12,0,"fly-card-0"] and state()[3] == 12
    print(js("return Array.from(Services.console.getMessageArray()).filter(m=>/fly-mode|browser-init.js/i.test(m.message)).map(m=>m.message).slice(-5)"))
    png = call("WebDriver:TakeScreenshot",full=False)["value"]
    (ROOT / "fly-test.png").write_bytes(base64.b64decode(png))
    press("d")
    press("ArrowDown")
    print("move",state())
    assert state()[1:3] == [0,"fly-card-5"]
    press("Escape")
    time.sleep(.4)
    print("cancel",state())
    assert state()[1:3] == [0,None] and js("return window.flySelections") == 0
    press("F8")
    press("s")
    press("Enter")
    time.sleep(.6)
    print("commit",state())
    assert state()[1:3] == [4,None] and js("return window.flySelections") == 1
    press("F8")
    time.sleep(.3)
    js("document.getElementById('fly-card-9').click()")
    for _ in range(25):
        zoom = js("return window.gBrowser.tabpanels.getAnimations().some(a=>a.effect.getKeyframes().some(k=>k.transform?.includes('scale')))") 
        if zoom: break
        time.sleep(.02)
    assert zoom, "live zoom was not observed"
    print("PASS live zoom")
    time.sleep(.65)
    assert state()[1:3] == [9,None]
    print("PASS including click")
    def cards():
        return js("""return window.gBrowser.visibleTabs.flatMap((t,i)=>{
          const b=t.linkedBrowser, p=document.getElementById(t.linkedPanel);
          if(!p?.classList.contains("live-card")) return [];
          return [[i,b.docShellIsActive,b.hasLayers,b.browsingContext.currentWindowGlobal.innerWindowId,
            Math.round(b.getBoundingClientRect().x),Math.round(b.getBoundingClientRect().width)]];
        })""")
    def navigate(key):
        keys=["\ue00a","\ue008",dict(left="\ue012",right="\ue014",up="\ue013",down="\ue015")[key]]
        call("WebDriver:PerformActions",actions=[dict(type="key",id="keyboard",actions=[
          dict(type=kind,value=k) for kind,seq in [("keyDown",keys),("keyUp",keys[::-1])] for k in seq])])
    def modifier(key,down):
        call("WebDriver:PerformActions",actions=[dict(type="key",id="keyboard",actions=[
          dict(type="keyDown" if down else "keyUp",value=key)])])
        time.sleep(.1)
    def pointer(x,y,dx,dy):
        actions=[dict(type="pointerMove",duration=0,x=x,y=y,origin="viewport"),dict(type="pointerDown",button=0)]
        if dx or dy: actions.append(dict(type="pointerMove",duration=240,x=x+dx,y=y+dy,origin="viewport"))
        actions.append(dict(type="pointerUp",button=0))
        call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",parameters={"pointerType":"mouse"},actions=actions)])
        time.sleep(.35)
    def mouse(selector,dx=0,dy=0):
        x,y=js("const r=document.querySelector("+json.dumps(selector)+").getBoundingClientRect();return [Math.floor(r.x+r.width/2),Math.floor(r.y+r.height/2)]")
        pointer(x,y,dx,dy)
    def check(key,index):
        navigate(key)
        time.sleep(.45)
        print(key,state(),cards())
        assert state()[1]==index
    if "--groups" in sys.argv:
        press("F8")
        time.sleep(.65)
        for _ in range(2):
            mouse(".flow:not(.current):not(.folded) .fold-flow")
        assert js("""const [a,b]=Array.from(document.querySelectorAll('.flow.folded'),n=>n.getBoundingClientRect());
          const scene=document.querySelector('#fly .scene');
          return a.height<=48 && b.y>a.bottom && scene.scrollWidth===scene.clientWidth""")
        (ROOT/"collapsed-check.png").write_bytes(base64.b64decode(call("WebDriver:TakeScreenshot",full=False)["value"]))
        for _ in range(2): mouse(".folded .fold-flow")
        def group_drag():
            x,y,dx,dy=js("""const mid=i=>{const r=document.getElementById('fly-card-'+i).getBoundingClientRect();
              return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)]};
              const [x,y]=mid(9),[u,v]=mid(10);return [x,y,u-x,v-y]""")
            pointer(x,y,dx,dy)
            assert js("return !!document.querySelector('.group-editor')")
        group_drag()
        press("Escape")
        assert len(flows()[-1][1])==4
        group_drag()
        for c in "Research": press(c)
        press("Enter")
        time.sleep(1)
        print("grouped",state(),flows())
        assert js("return document.querySelectorAll('.tile.grouped').length===1 && document.querySelectorAll('.tile').length===11")
        mouse(".tile.grouped")
        time.sleep(.7)
        print("panes",state(),cards())
        (ROOT/"group-check.png").write_bytes(base64.b64decode(call("WebDriver:TakeScreenshot",full=False)["value"]))
        assert js("return document.querySelectorAll('.live-card[data-pane] .card-strip:not([hidden])').length===1")
        mouse(".live-card[data-pane]:not([data-current]) browser[type=content]")
        print("selected pane",state(),cards())
        assert state()[1]==10
        mouse(".live-card[data-current] .card-pin")
        js("window.CardFlows.toggleFavorite(window.gBrowser.selectedTab)")
        assert js("return document.querySelector('#pins-sidebar .pins-grid button').title.includes('Research')")
        mouse(".live-card[data-current] .card-align")
        assert len(cards())==2
        assert js("return document.querySelectorAll('#pins-sidebar .pins-grid .pin-pair img').length===2")
        mouse(".live-card .pane-grip:not([hidden])",152)
        print("resized panes",cards())
        assert next(c[5] for c in cards() if c[0]==10)>830
        js("""const grip=document.querySelector('.live-card[data-current] .card-grip');
          grip.focus();""")
        press("ArrowRight")
        time.sleep(.35)
        assert js("return document.querySelector('.live-card[data-current]').offsetWidth>window.gBrowser.tabpanels.clientWidth")
        print("PASS pane divider and oversize group")
        print("PASS two live pages, shared header and pin")
        call("Marionette:Quit",flags=["eForceQuit"])
        return
    if "--polish" in sys.argv:
        def shot(name):
            (ROOT/(name+".png")).write_bytes(base64.b64decode(call("WebDriver:TakeScreenshot",full=False)["value"]))
        def geometry():
            return js("""const d=window.gBrowser.tabpanels.getBoundingClientRect(),
              p=document.querySelector('.live-card[data-current]'),r=p?.getBoundingClientRect();
              return [d.width,p?.offsetWidth,r?Math.round(r.x+r.width/2-d.x-d.width/2):null,
                r?Math.round(r.y+r.height/2-d.y-d.height/2):null,
                document.getElementById('PersonalToolbar').getBoundingClientRect().height,
                window.gBrowser.tabpanels.style.getPropertyValue('--canvas-scale')]""")
        print("header",js("""return ['#flow-picker','#new-card','#sidebar-button','#TabsToolbar'].map(s=>{
          const r=document.querySelector(s).getBoundingClientRect();return [s,r.x,r.y,r.width,r.height]})"""))
        mouse("#card-settings")
        shot("options")
        mouse("#card-options label:nth-of-type(2)")
        print("bar",geometry())
        assert geometry()[4]>0
        mouse("#card-options label:nth-of-type(2)")
        mouse("#snap-cards")
        press("Escape")
        js("window.gBrowser.setIcon(window.gBrowser.selectedTab,'chrome://browser/skin/pin.svg')")
        mouse(".live-card[data-current] .card-pin")
        js("window.CardFlows.toggleFavorite(window.gBrowser.selectedTab)")
        assert js("""const i=document.querySelector('#pins-sidebar .pins-grid button img');
          return !!i && i.naturalWidth>0 && i.src===window.gBrowser.selectedTab.getAttribute('image')""")
        check("up",4)
        mouse(".live-card[data-current] .card-pin")
        js("window.CardFlows.toggleFavorite(window.gBrowser.selectedTab)")
        mouse("#pins-button")
        mouse("#pinned-cards .pins-tabs button:last-child")
        shot("pinned-menu")
        assert js("return Array.from(document.querySelectorAll('#pinned-cards h3'),e=>e.textContent)")==["Development","Explore"]
        mouse("#pinned-cards .unpin")
        assert js("return document.querySelectorAll('#pins-sidebar .pins-grid button').length")==1
        mouse("#pinned-cards div:not(.pins-tabs) button")
        assert state()[1]==9
        press("F8")
        time.sleep(.5)
        mouse("#fly .flow:nth-child(2) .fold-flow")
        assert js("return !!document.querySelector('#fly .folded')")
        press("Escape")
        time.sleep(.4)
        js("""window.gBrowser.tabpanels.dispatchEvent(new window.WheelEvent('wheel',
          {bubbles:true,cancelable:true,altKey:true,deltaY:Math.log(1/.36)/.0018,clientX:410,clientY:380}))""")
        time.sleep(.6)
        before=cards()
        def ready():
            return js("return window.CardFlows.readyFrames()")
        initial_ready=ready()
        modifier("\ue009",True)
        press("t")
        modifier("\ue009",False)
        time.sleep(.55)
        print("draft",state(),geometry(),flows())
        draft_ready=ready()
        mouse("#card-destination")
        shot("destination-menu")
        mouse("#card-destinations button:nth-child(2)")
        print("moved draft",state(),geometry(),flows())
        assert flows()[1][1][-1]==12 and geometry()[2:4]==[0,0] and state()[-1]=="urlbar-input"
        js("""window.addEventListener('CardFlowsChanged',()=>{
          window.requestAnimationFrame(()=>window.requestAnimationFrame(()=>{
            window.returnReady=window.CardFlows.readyFrames();
          }));
        },{once:true})""")
        press("Escape")
        time.sleep(.45)
        recovered=js("return window.returnReady")
        print("prepared images before, during, immediately after cancel",initial_ready,draft_ready,recovered)
        print("escape",state(),flows(),geometry())
        assert state()[:2]==[12,9]
        assert [(t[0],t[4:]) for t in before]==[(t[0],t[4:]) for t in cards()]
        assert js("return window.CardFlows.flows[1].collapsed")
        print("PASS empty Escape restored original canvas and collapsed flow")
        for delta in [70,70,-70,-70]:
            x0=geometry()[2]
            js("""window.gBrowser.tabpanels.dispatchEvent(new window.WheelEvent('wheel',
              {bubbles:true,cancelable:true,shiftKey:true,deltaX:%d,clientX:410,clientY:380}))"""%delta)
            time.sleep(.12)
            assert abs(geometry()[2]-x0+delta)<=1,(x0,delta,geometry())
        print("PASS post-cancel scroll deltas")
        modifier("\ue009",True)
        press("t")
        modifier("\ue009",False)
        press("Escape")
        time.sleep(.35)
        assert state()[:2]==[12,9] and abs(float(geometry()[-1])-.36)<.001
        print("PASS immediate Ctrl+T cancellation")
        modifier("\ue009",True)
        press("t")
        modifier("\ue009",False)
        time.sleep(.8)
        print("new",state(),geometry(),flows())
        shot("new-card")
        g=geometry()
        assert g[0]==g[1] and g[2:5]==[0,0,0] and abs(float(g[-1])-.36)<.001 and state()[-1]=='urlbar-input'
        assert flows()[-1][1][-1]==12
        press("a")
        time.sleep(.55)
        shot("new-card-search")
        assert js("return window.gURLBar.view.isOpen")
        press("Escape")
        assert state()[0]==13
        mouse(".live-card[data-current] .card-close")
        mouse("#close-card-confirm")
        print("close",state())
        assert state()[0]==12
        mouse("#pins-sidebar .pins-grid button")
        assert state()[1]==9 and geometry()[-1]=='1'
        press("F8")
        time.sleep(.4)
        mouse("#fly .folded .fold-flow")
        assert not js("return !!document.querySelector('#fly .folded')")
        press("Escape")
        time.sleep(.35)
        mouse("#new-card")
        time.sleep(.5)
        print("aligned new",geometry())
        assert geometry()[0]==geometry()[1] and geometry()[2:]==[0,0,0,'1']
        mouse(".live-card[data-current] .card-site",-141)
        assert geometry()[2:4]==[0,0],geometry()
        press("F8")
        time.sleep(.5)
        mouse("#fly .flow:nth-child(2) .fold-flow")
        press("Escape")
        time.sleep(.5)
        print("PASS card polish")
        call("Marionette:Quit",flags=["eForceQuit"])
        return
    if "--address" in sys.argv:
        def snapshot(name):
            print(name,state(),js("""return ['#urlbar-container','#urlbar-input','#nav-bar','#sidebar-button','.live-card[data-current] .card-site'].map(s=>{
              const e=document.querySelector(s),r=e.getBoundingClientRect();
              return [s,r.x,r.y,r.width,r.height,window.getComputedStyle(e).opacity,document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.id]
            })"""))
            (profile/(name+".png")).write_bytes(base64.b64decode(call("WebDriver:TakeScreenshot",full=False)["value"]))
        snapshot("idle")
        assert js("""const c=document.getElementById('urlbar-container');
          const child=document.createElement('span');c.append(child);child.setAttribute('showing','true');
          const visible=window.getComputedStyle(c).opacity==='1';child.remove();
          return visible===document.documentElement.matches("[kivo-unified]:not([kivo-context])")""")
        unified=js("return document.documentElement.hasAttribute('kivo-unified')")
        if unified:
            js("window.CardFlows.jumpCard(window.gBrowser.visibleTabs[10])")
            time.sleep(.35)
            assert js("return !!document.querySelector('#kivo-more').clientWidth && !!document.querySelector('#kivo-view .view-switch').clientWidth")
            mouse("#urlbar-input")
        else:
            mouse(".live-card:not([data-current]) .card-site")
        snapshot("editor")
        assert state()[1]==10 and state()[-1]=="urlbar-input"
        assert js("""const input=document.getElementById("urlbar-input"),r=input.getBoundingClientRect();
          return input.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))""")
        press("a")
        time.sleep(.7)
        snapshot("suggest")
        assert js("return window.gURLBar.view.isOpen")
        js("""window.gBrowser.tabpanels.parentElement.dispatchEvent(new window.WheelEvent('wheel',
            {altKey:true,deltaY:120,clientX:600,clientY:320,bubbles:true,cancelable:true}))""")
        time.sleep(.35)
        assert js("""return !window.gURLBar.view.isOpen && !window.gURLBar.focused &&
          window.getComputedStyle(document.getElementById('urlbar-container')).opacity==='0'""")
        if unified:
            assert js("return !!document.querySelector('#kivo-scale')?.clientWidth")
            mouse(".live-card[data-current] .card-site")
            snapshot("card-address")
            assert js("""const r=document.querySelector('.live-card[data-current] .card-site').getBoundingClientRect();
              const e=document.querySelector('#urlbar-input').getBoundingClientRect();
              return window.gURLBar.focused && e.bottom>r.top && e.top<r.bottom && e.top>40""")
            js("window.gURLBar.view.close();window.gURLBar.inputField.blur()")
        print("PASS background indicator and zoom dismiss editor")
        press("Escape")
        modifier("\ue009",True)
        press("l")
        modifier("\ue009",False)
        assert state()[-1]=="urlbar-input"
        for c in "about:robots": press(c)
        press("Enter")
        time.sleep(1)
        def uri():
            return js("return window.gBrowser.selectedBrowser.currentURI.spec")
        print(uri())
        assert uri()=="about:robots"
        if unified and js("return document.documentElement.hasAttribute('kivo-context')"):
            mouse("#kivo-view button:nth-child(2)")
        mouse("#back-button" if unified else ".live-card[data-current] [title=Back]")
        time.sleep(.6)
        assert uri()!="about:robots"
        mouse("#forward-button" if unified else ".live-card[data-current] [title=Forward]")
        time.sleep(.6)
        assert uri()=="about:robots"
        mouse("#reload-button" if unified else ".live-card[data-current] [title=Reload]")
        print("PASS native address, suggestions, shortcut, navigation")
        call("Marionette:Quit",flags=["eForceQuit"])
        return
    def test_sidebar():
        press("F8")
        time.sleep(.4)
        initial=state()
        for opened in [True,False]:
            mouse("#sidebar-button")
            fit=js("""const fly=document.getElementById('fly').getBoundingClientRect(),
              deck=window.gBrowser.tabpanels.getBoundingClientRect(),
              sidebar=document.getElementById("sidebar-container").getBoundingClientRect();
              return [fly.x,fly.width,deck.x,deck.width,sidebar.width]""")
            print("Fly sidebar",fit)
            assert fit[:2]==fit[2:4] and (fit[4]>0)==opened and state()[2]==initial[2]
        press("Escape")
        time.sleep(.4)
    test_sidebar()
    def verify_alt():
        geometry="return [window.gBrowser.tabpanels.clientHeight,document.getElementById('toolbar-menubar').getBoundingClientRect().height]"
        before=js(geometry)
        assert not js("return Services.prefs.getBoolPref('ui.key.menuAccessKeyFocuses')")
        for _ in range(3):
            press("\ue00a")
            time.sleep(.2)
            assert js(geometry)==before, (before,js(geometry))
        print("PASS Alt tap kept viewport stable",before)
    verify_alt()
    press("F4")
    time.sleep(.25)
    assert cards() and js("return !document.querySelector('.card-strip [title*=F4]')")
    mouse(".live-card[data-current] .card-site",-131)
    print("header drag",cards())
    assert cards()[0][4]==-118
    js("window.CardFlows.undoCanvas()")
    time.sleep(.3)
    mouse(".live-card[data-current] .card-align")
    assert cards()[0][4]==10
    if desktop:
        # Firefox on Windows routes native wheel input by the actual window at
        # the screen point, even when Marionette reports document.hasFocus().
        import ctypes
        from ctypes import wintypes
        user=ctypes.windll.user32
        pid=js("return Services.appinfo.processID")
        def owner(hwnd):
            value=wintypes.DWORD()
            user.GetWindowThreadProcessId(hwnd,ctypes.byref(value))
            return value.value
        x,y=js("""const d=window.devicePixelRatio;
            return [Math.round((window.mozInnerScreenX+350)*d),Math.round((window.mozInnerScreenY+440)*d)]""")
        native=owner(user.WindowFromPoint(wintypes.POINT(x,y)))==pid
    if desktop and not native:
        print("SKIP native Windows wheel (obscured window), testing remote page input")
        call("Marionette:SetContext",value="content")
    modifier("\ue008",True)
    if desktop and native:
        js("""const u=window.windowUtils, d=window.devicePixelRatio;
          u.sendNativeMouseScrollEvent(Math.round((window.mozInnerScreenX+350)*d),
            Math.round((window.mozInnerScreenY+440)*d),0x020A,0,-120,0,0x100,1,
            window.gBrowser.selectedBrowser);""")
        time.sleep(.35)
    else:
        call("WebDriver:PerformActions",actions=[dict(type="wheel",id="wheel",actions=[
            dict(type="scroll",duration=0,x=350,y=440,deltaX=0,deltaY=110,origin="viewport")])])
    modifier("\ue008",False)
    if desktop and not native: call("Marionette:SetContext",value="chrome")
    time.sleep(.3)
    print("shift wheel",cards())
    assert cards()[0][4]<5
    mouse(".live-card[data-current] .card-align")
    modifier("\ue00a",True)
    mouse(".live-card[data-current] browser[type=content]",-93,144)
    modifier("\ue00a",False)
    def xy():
        return js("""const d=window.gBrowser.tabpanels.getBoundingClientRect(),
            p=document.querySelector(".live-card[data-current]").getBoundingClientRect();
            return [Math.round(p.x-d.x),Math.round(p.y-d.y)]""")
    print("alt drag",xy(),cards())
    assert xy()==[-93,144] and len(cards())>3
    modifier("\ue00a",True)
    mouse(".live-card[data-current] browser[type=content]",93,-144)
    modifier("\ue00a",False)
    assert xy()==[0,0]
    # Exercise the remote frame directly as well as chrome hit testing.
    call("Marionette:SetContext",value="content")
    js("""const b=document.createElement("button");
      b.id="card-input-test"; b.style.cssText="position:fixed;inset:0;width:100%;height:100%;z-index:2147483647";
      b.dataset.clicks="";
      b.addEventListener("click",e=>{b.dataset.clicks+=e.altKey?"A":e.shiftKey?"S":"N";});
      document.body.append(b);""")
    for key,dx in [("\ue008",0),("\ue00a",0),("\ue00a",-70)]:
        modifier(key,True)
        pointer(240,250,dx,0)
        modifier(key,False)
    clicks=js("const b=document.getElementById('card-input-test');b.remove();return b.dataset.clicks")
    call("Marionette:SetContext",value="chrome")
    print("modified page clicks",clicks,xy())
    assert clicks=="SA" and xy()==[-70,0]
    mouse(".live-card[data-current] .card-align")
    def alt_scroll(delta,x=350,y=440):
        modifier("\ue00a",True)
        call("WebDriver:PerformActions",actions=[dict(type="wheel",id="wheel",actions=[
            dict(type="scroll",duration=0,x=x,y=y,deltaX=0,deltaY=delta,origin="viewport")])])
        modifier("\ue00a",False)
        time.sleep(.3)
    def scale():
        return float(js("return window.gBrowser.tabpanels.style.getPropertyValue('--canvas-scale')"))
    if "--zoom-steps" in sys.argv:
        def zoom_state():
            return js("""const t=window.gBrowser.selectedTab,d=window.gBrowser.tabpanels,
              p=document.getElementById(t.linkedPanel);
              return [d.hasAttribute("data-maximized"),d.hasAttribute("data-canvas"),
                p.offsetWidth,d.clientWidth,p.offsetHeight===d.clientHeight,
                window.CardFlows.widths.get(t),window.gBrowser.visibleTabs.indexOf(t),
                p.querySelector(".card-grip").getBoundingClientRect().width]""")
        mouse(".live-card:not([data-current]) .card-grip",-180)
        saved=js("return window.CardFlows.widths.get(window.gBrowser.visibleTabs[10])")
        assert 400<=saved<=440,saved
        alt_scroll(160,960)
        alt_scroll(-160,960)
        print("100%",scale(),zoom_state(),cards())
        assert scale()==1 and zoom_state()[1] and state()[1]==9
        alt_scroll(-100,960)
        info=zoom_state()
        print("aligned",info,cards())
        assert js("const hint=document.getElementById('canvas-controls');return !hint.hidden && hint.textContent.includes('fit window')")
        time.sleep(3.2)
        assert js("return document.getElementById('canvas-controls').hidden")
        assert info[:3]==[False,False,saved] and info[6]==10
        assert js("return !document.elementFromPoint(960,440).closest('.live-card[data-current]')")
        alt_scroll(-100,960)
        info=zoom_state()
        print("maximized",info)
        assert info[0] and info[2]==info[3] and info[4:] == [True,saved,10,0]
        assert len(cards())==1
        alt_scroll(-100,960)
        assert zoom_state()==info
        alt_scroll(100,960)
        info=zoom_state()
        print("aligned again",scale(),info)
        assert scale()==1 and info[:3]==[False,False,saved] and info[6]==10
        alt_scroll(100,960)
        info=zoom_state()
        print("restored",scale(),info)
        assert .35<scale()<1 and info[:3]==[False,True,saved] and info[5:7]==[saved,10]
        old=scale()
        alt_scroll(100,960)
        assert scale()<old
        mouse("#canvas-controls button")
        alt_scroll(-100,620)
        alt_scroll(-100,620)
        assert zoom_state()[0]
        press("Escape")
        time.sleep(.3)
        assert zoom_state()[:3]==[False,False,saved]
        print("PASS zoom ladder, temporary maximize, restored width and Escape")
        def wheel_burst(delta,count=1,mode=0,alt=True):
            js("""const d=window.gBrowser.tabpanels;
              for (let n=0;n<%d;n++) d.dispatchEvent(new window.WheelEvent("wheel",{
                bubbles:true,cancelable:true,altKey:%s,shiftKey:%s,deltaMode:%d,
                deltaY:%d,clientX:620,clientY:440}));
              window.framesAfterWheel=null;
              window.requestAnimationFrame(()=>window.requestAnimationFrame(()=>{
                window.framesAfterWheel=window.CardFlows.readyFrames();
              }))"""%(count,json.dumps(alt),json.dumps(not alt),mode,delta))
            time.sleep(.15)
        wheel_burst(-3,3,1)
        assert zoom_state()[0] and state()[1]==10
        wheel_burst(192)
        assert scale()==1 and zoom_state()[:3]==[False,False,saved]
        wheel_burst(192)
        assert .70<scale()<.71 and zoom_state()[2]==saved
        time.sleep(.85)
        ready=js("return window.CardFlows.readyFrames()")
        wheel_burst(1500,alt=False)
        sparse=len(cards())
        assert 0<sparse<6
        wheel_burst(-1500,alt=False)
        recovered=js("return window.framesAfterWheel")
        print("sparse return",ready,sparse,recovered)
        assert ready>=5 and recovered>=ready-1
        wheel_burst(-192)
        assert scale()==1
        wheel_burst(-2,8)
        assert not zoom_state()[0]
        print("PASS rapid ticks, sparse region and pixel-wheel guard")
        call("Marionette:Quit",flags=["eForceQuit"])
        return
    alt_scroll(160)
    assert .35<scale()<1
    before=xy()
    js("""const panel=window.gBrowser.tabpanels;
        window.dragStats={translations:0,layouts:0};
        window.dragObserver=new window.MutationObserver(()=>{
            if(panel.style.translate) window.dragStats.translations++;
            else window.dragStats.layouts++;
        });
        window.dragObserver.observe(panel,{attributes:true,attributeFilter:["style"]});""")
    call("Marionette:SetContext",value="content")
    initial=js("""const el=document.createElement('div');
        el.id='card-selectable';
        el.style.cssText="position:fixed;inset:0;z-index:2147483647;font:16px/20px monospace;user-select:text;background:white;overflow:auto";
        el.textContent="Some selectable text for the canvas pan check. ".repeat(2000);
        document.body.append(el);
        window.getSelection().removeAllRanges();
        return [window.scrollY,el.scrollTop]""")
    modifier("\ue00a",True)
    pointer(240,250,-65,-38)
    modifier("\ue00a",False)
    call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",parameters={"pointerType":"mouse"},actions=[
        dict(type="pointerMove",duration=160,x=100,y=100,origin="viewport")])])
    time.sleep(.2)
    result=js("""const el=document.getElementById('card-selectable');
        const data=[window.scrollY,el.scrollTop,window.getSelection().isCollapsed];
        el.remove();return data""")
    call("Marionette:SetContext",value="chrome")
    after=xy()
    stats=js("window.dragObserver.disconnect();return window.dragStats")
    print("zoomed text drag",initial,result,before,after,stats)
    assert result==initial+[True] and abs(after[0]-before[0]+65)<=1
    assert js("return !window.gBrowser.tabpanels.parentElement.hasAttribute('panning')")
    alt_scroll(2000)
    print("zoom floor",scale(),len(cards()),state())
    assert scale()==.05 and js("return document.querySelectorAll('.map-tile').length")>6 and not state()[2]
    verify_alt()
    assert js("""return [...document.querySelectorAll(".live-card")].every(p=>
      p.querySelector(".card-align").getBoundingClientRect().width &&
      p.querySelector(".card-grip").getBoundingClientRect().width)""")
    js("Services.prefs.setBoolPref('cardbrowser.zoomToFlows',true)")
    alt_scroll(100)
    assert state()[2]=="fly-card-9"
    x,y=js("""const b=document.querySelector("#fly-card-5 .preview").getBoundingClientRect();
        return [Math.round(b.left+b.width*.4),Math.round(b.top+b.height*.6)]""")
    alt_scroll(-100,x,y)
    time.sleep(.2)
    assert not state()[2] and scale()==.1 and state()[1]==5, state()
    assert js(f"""const b=document.querySelector('.map-tile[data-active]').getBoundingClientRect();
        return b.left<={x} && b.right>={x} && b.top<={y} && b.bottom>={y}""")
    alt_scroll(-750,x,y)
    assert scale()>.35 and len(cards())>0
    print("PASS hovered Fly tile became live under the pointer")
    if "--static" in sys.argv:
        for _ in range(30):
            if js("return window.CardFlows.readyFrames()")>=2: break
            time.sleep(.1)
        assert js("return window.CardFlows.readyFrames()>=2 && !document.querySelector('.pan-frame,[data-pan-frame]')")
        print("PASS detached background frames prepared after Fly Mode")
    press("F8")
    time.sleep(.4)
    js("document.getElementById('fly-card-9').scrollIntoView({block:'nearest'})")
    x,y=js("""const b=document.querySelector("#fly-card-9 .preview").getBoundingClientRect();
        return [Math.round(b.left+b.width/2),Math.round(b.top+b.height/2)]""")
    alt_scroll(-100,x,y)
    time.sleep(.25)
    assert state()[1]==9 and not state()[2]
    assert js("return !document.getElementById('canvas-controls').hidden")
    mouse("#canvas-controls button")
    assert scale()==1
    assert js("return window.CardFlows.readyFrames()===0")
    print("PASS live canvas zoom and Fly Mode round trip")
    if desktop:
        print("PASS desktop gestures", "with native wheel" if native else "with remote page wheel")
        call("Marionette:Quit",flags=["eForceQuit"])
        return
    press("Escape")
    time.sleep(.25)
    call("WebDriver:SetWindowRect",width=5120,height=1440)
    time.sleep(.45)
    print("wide viewport",js("return [window.gBrowser.tabpanels.clientWidth,window.gBrowser.tabpanels.clientHeight]"))
    assert js("return window.gBrowser.tabpanels.clientWidth")>2400
    mouse(".live-card[data-current] .card-site",-117)
    assert xy()==[483,0],xy()
    mouse(".live-card[data-current] .card-align")
    assert xy()==[600,0]
    for trial in range(2):
        h=js("return window.gBrowser.tabpanels.clientHeight")
        distance=int(h*.61)
        modifier("\ue00a",True)
        for n in range(1,4):
            pointer(850,200,-21,distance)
            top=js("""const deck=window.gBrowser.tabpanels.getBoundingClientRect();
                return [...document.querySelectorAll('.live-card')].map(p=>Math.round(p.getBoundingClientRect().top-deck.top))""")
            print("canvas",trial,n,state(),top)
            assert state()[1]==9 and n*distance%h in top and n*distance%h-h in top
        modifier("\ue00a",False)
        assert state()[1]==9
        press("Escape")
        time.sleep(.35)
    call("WebDriver:SetWindowRect",width=1440,height=960)
    time.sleep(.35)
    mouse(".live-card[data-current] .card-align")
    print("PASS pointer panning")
    print("live",cards())
    before=cards()
    assert [c[0] for c in before]==[9,10,11]
    navigate("right")
    time.sleep(.07)
    print("during motion",cards())
    time.sleep(.5)
    after=cards()
    assert before[1][3]==after[1][3] and state()[1]==10 and after[1][4]<before[1][4]
    check("up",5)  # The hovered Fly tile is now the remembered card.
    check("left",4)
    check("down",10)
    for direction,index in [("left",9),("up",4),("right",5),("down",9)]:
        check(direction,index)
        assert cards()
    check("up",5)
    check("left",4)
    before=cards()
    mouse(".live-card[data-current] .card-grip",-275)
    after=cards()
    print("drag",before,after)
    assert after[0][5] < before[0][5]-225 and after[1][5]==before[1][5]
    assert before[1][3]==after[1][3]
    mouse(".live-card:not([data-current]) .card-grip",-245)
    print("second drag",cards())
    assert len(cards())>=4 and all(c[1] and c[2] for c in cards())
    (ROOT/"cards-test.png").write_bytes(base64.b64decode(call("WebDriver:TakeScreenshot",full=False)["value"]))
    resized=cards()[0][5]
    check("down",9)
    check("up",4)
    assert cards()[0][5]==resized
    mouse(".live-card:not([data-current]) .card-site")
    assert state()[1]==5
    js("""document.querySelector('.live-card[data-current] .card-strip').dispatchEvent(
        new window.WheelEvent("wheel",{deltaX:90,bubbles:true,cancelable:true}))""")
    time.sleep(.35)
    assert cards()[0][4]==-80
    def sidebar():
        return js("return [window.gBrowser.tabpanels.clientWidth, document.getElementById('sidebar-button').getAttribute('checked')]")
    initial=sidebar()
    mouse("#sidebar-button")
    print("sidebar",initial,sidebar(),cards())
    assert sidebar()!=initial
    assert state()[1]==5
    # The native sidebar adds a border inside the card. Measure the outer
    # panel and its position relative to the deck, not the page's viewport.
    assert js("""const deck=window.gBrowser.tabpanels;
      const p=document.getElementById(window.gBrowser.visibleTabs[4].linkedPanel);
      return [p.offsetWidth,Math.round(p.getBoundingClientRect().left-deck.getBoundingClientRect().left)]""")==[325,-90]
    mouse("#sidebar-button")
    assert sidebar()==initial and cards()[0][4]==-80
    print("PASS sidebar round trip")
    mouse(".live-card:not(.card-out) .card-strip button:last-child:not([hidden])")
    assert state()[1]==6
    print(js("return Array.from(Services.console.getMessageArray()).filter(m=>/live-cards|fly-mode|browser-init.js/i.test(m.message)).map(m=>m.message).slice(-4)"))
    print("PASS live panels, resizing and navigation")
    def drag_card(source,dest):
        x,y,u,v=js("""const pt=s=>{const r=document.querySelector(s).getBoundingClientRect();
          return [Math.floor(r.x+r.width*.82),Math.floor(r.y+r.height/2)]};
          return [...pt(%s),...pt(%s)]"""%(json.dumps(source),json.dumps(dest)))
        call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",parameters={"pointerType":"mouse"},actions=[
          dict(type="pointerMove",duration=0,x=x,y=y,origin="viewport"),
          dict(type="pointerDown",button=0),
          dict(type="pointerMove",duration=400,x=u,y=v,origin="viewport"),
          dict(type="pointerUp",button=0)])])
        time.sleep(.4)
        print("drop",flows(),state())
    press("F8")
    time.sleep(.4)
    mouse(".new-flow")
    for c in "draft": press(c)
    press("Enter")
    time.sleep(.3)
    print("created",flows())
    assert flows()[-1]==["draft",[]]
    assert js("""const line=document.querySelector('.flow:last-child');
      const a=line.querySelector('.add-card').getBoundingClientRect();
      const b=line.querySelector('.delete-flow').getBoundingClientRect();
      return a.width===b.width && a.height===b.height && a.y===b.y""")
    mouse(".flow:last-child .flow-name")
    for c in "Notes": press(c)
    press("Enter")
    time.sleep(.3)
    assert flows()[-1]==["Notes",[]]
    drag_card("#fly-card-9",".flow:last-child .row")
    assert flows()[-1][1]==[9] and state()[2] is not None
    drag_card("#fly-card-8","#fly-card-7")
    assert flows()[1][1]==[4,5,6,7,8]
    mouse(".flow:last-child .add-card")
    print("new card",flows())
    assert flows()[-1][1]==[9,12]
    check("up",10)
    check("up",6)
    check("right",7)
    check("right",8)
    check("right",8)
    check("down",10)
    check("up",8)
    press("F8")
    time.sleep(.6)
    assert js("return document.querySelectorAll('#fly .tile').length===13")
    press("Escape")
    time.sleep(.35)
    print("PASS named flows and drag")
    for i in [7,6,5,4]: check("left",i)
    mouse(".live-card:not([data-current]) .card-site")
    assert state()[1]==5
    js("""document.querySelector('.live-card[data-current] .card-strip').dispatchEvent(
        new window.WheelEvent("wheel",{deltaX:90,bubbles:true,cancelable:true}))""")
    time.sleep(.4)
    assert cards()[0][4]==-80
    check("down",10)
    check("up",5)
    assert cards()[0][4]==-80
    check("down",10)
    press("F8")
    time.sleep(.4)
    js("document.querySelector('.flow:last-child').scrollIntoView({block:'end'})")
    time.sleep(.25)
    drag_card(".flow:last-child .flow-grip",".flow:nth-child(2) .flow-grip")
    print("row order",flows())
    assert flows()[1][0]=="Notes"
    js("document.querySelector('.scene').scrollTop=0")
    time.sleep(.2)
    drag_card(".flow:nth-child(2) .flow-grip",".flow:first-child .flow-grip")
    assert flows()[0][0]=="Notes"
    press("Escape")
    time.sleep(.35)
    # Emulate a profile saved by the previous two-mode build.
    js("""ChromeUtils.importESModule('moz-src:///browser/components/sessionstore/SessionStore.sys.mjs')
        .SessionStore.setCustomWindowValue(window,'cardbrowser-view-mode','full')""")
    call("Marionette:Quit",flags=["eForceQuit"])

if "--perf" in sys.argv and "--burst" in sys.argv:
    import demo
    demo.SITES.extend(demo.SITES[:2])
if "--settings" in sys.argv or "--palette" in sys.argv or "--zoom-burst" in sys.argv or "--spaces" in sys.argv or "--static" in sys.argv or "--address" in sys.argv or "--polish" in sys.argv or "--zoom-steps" in sys.argv or "--groups" in sys.argv:
    from canvas_perf import static_sites
    static_sites()
elif "--recovery" in sys.argv or "--close" in sys.argv or "--menu" in sys.argv:
    from canvas_perf import static_sites
    static_sites()
with tempfile.TemporaryDirectory(dir=ROOT,ignore_cleanup_errors=True) as tmp:
    profile = Path(tmp)
    for restore in range(4) if "--startup" in sys.argv else ((False,) if desktop or "--zoom-burst" in sys.argv or "--diagnostics" in sys.argv or "--perf" in sys.argv or "--address" in sys.argv or "--zoom-steps" in sys.argv else (False,True)):
        if restore and ("--recovery" in sys.argv or "--close" in sys.argv or "--menu" in sys.argv): break
        process = launch(profile,True,desktop)
        try: test(profile,process,restore)
        finally:
            try: process.wait(timeout=12)
            except Exception: process.terminate()


