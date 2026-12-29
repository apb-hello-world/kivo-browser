"""Exercise First Flight on disposable profiles with the real browser runtime."""
import os, json, socket, time, tempfile, sys, subprocess, base64
from pathlib import Path
stage=Path(Path("dist/stage.txt").read_text())
dev="--dev" in sys.argv
exe=Path("firefox/obj-fly/dist/bin/firefox.exe").resolve() if dev else stage/"runtime"/"Kivo.exe"
if not dev:
    # Match the launcher while bypassing the machine's real update queue.
    os.environ["XUL_APP_FILE"]=str(exe.parent/"browser/application.ini")
profile=Path(tempfile.mkdtemp(prefix="FirstFlightTest"))
# Marionette defaults suppress both Firefox's privacy tab and the New Tab UI.
# Exercise the packaged defaults instead, including the startup URL.
prefs='user_pref("marionette.port",0);\nuser_pref("remote.prefs.recommended",false);\n'
if dev: prefs+='user_pref("cardbrowser.flyMode",true);\nuser_pref("cardbrowser.firstFlight.preview",true);\nuser_pref("browser.aboutwelcome.enabled",false);\nuser_pref("datareporting.policy.dataSubmissionEnabled",false);\n'
# Exercise the tour in an isolated, already activated profile. beta_gate_test
# separately checks the complete activation handoff with a mock response.
prefs+='user_pref("cardbrowser.beta.activated",true);\n'
(profile/'user.js').write_text(prefs)

def test(relaunch=False):
    (profile/"MarionetteActivePort").unlink(missing_ok=True)
    flags=[] if "--visible" in sys.argv else ["-headless"]
    subprocess.Popen([exe,"-no-remote","-profile",profile,*flags,"-marionette"],env=dict(os.environ,MOZ_REMOTE_ALLOW_SYSTEM_ACCESS="1"))
    for _ in range(160):
        port=next(profile.rglob('MarionetteActivePort'),None)
        if port and port.stat().st_size: break
        time.sleep(.1)
    print(profile,port,flush=True)
    if not port: raise RuntimeError("Kivo test browser did not start")
    sock=socket.create_connection(('127.0.0.1',int(port.read_text().strip())),10)
    f=sock.makefile('rb')
    def recv():
        size=b''
        while (b:=f.read(1))!=b':':
            if not b: raise EOFError
            size+=b
        return json.loads(f.read(int(size)))
    print(recv())
    def call(name,**params):
        payload=json.dumps([0,1,name,params]).encode()
        sock.sendall(str(len(payload)).encode()+b':'+payload)
        _,_,err,result=recv()
        if err: raise RuntimeError(err)
        return result
    call("WebDriver:NewSession",capabilities={"alwaysMatch":{}})
    call("Marionette:SetContext",value="chrome")
    def js(script):
        return call("WebDriver:ExecuteScript",script=script,args=[],newSandbox=True)["value"]
    def tour(code):
        return js("const d=document.querySelector('#kivo-tour'),r=d?.firstChild.shadowRoot,q=s=>r.querySelector(s);"+code)
    def snap(n):
        time.sleep(.35)
        data=call("WebDriver:TakeScreenshot",full=False)["value"]
        Path(f'dist/tour-{n}.png').write_bytes(base64.b64decode(data))
    try:
        call("WebDriver:SetWindowRect",width=1370,height=840)
        for _ in range(100):
            if js("return !!window.CardFlows?.storageReady") and (relaunch or tour("return !!d?.open")):
                break
            time.sleep(.1)
        if not relaunch:
            # Marionette can connect after the entire first-run animation.
            # Verify automatic launch, then replay on a known clock.
            assert tour("return d?.open && !!q('canvas.intro')"), js("""return [
                Services.appinfo.name,window.CardFlows?.storageReady,gBrowser.tabs.length,gBrowser.currentURI.spec,
                Services.prefs.getBoolPref("cardbrowser.flyMode",false),
                Services.console.getMessageArray().filter(x=>/onboarding.js|live-cards.js|fly-mode.js|new-tab.js|flows.js/.test(x.message)).slice(-4).map(x=>x.message.slice(0,180))]""")
            tour("if(!q('.intro').hidden)q('.skip-intro').click()")
            assert tour("return q('.skip-intro').hidden && !q('section').inert")
            for _ in range(5):
                tour("q('.primary:not([hidden]),.skip-lesson:not([hidden])').click()")
            assert tour("return q('.primary').textContent==='Open Kivo'")
            tour("q('.primary').click()")
            time.sleep(.5)
            landing=js("""const m=window.CardFlows;return [m.spaces.map(w=>w.name),m.flows.map(f=>f.name),
                gBrowser.tabs.length,gBrowser.currentURI.spec,m.isFitted(gBrowser.selectedTab),
                gBrowser.selectedBrowser.clientWidth>gBrowser.tabpanels.clientWidth*.9,
                document.querySelector('#urlbar-container').matches(':focus-within')]""")
            print("First run landing",landing)
            assert landing==[['Home'],['Home','Unassigned'],1,'about:newtab',True,True,False]
            assert js("return !!document.querySelector('#kivo-start.quiet:not([hidden])')")
            call("Marionette:SetContext",value="content")
            for _ in range(50):
                if js("return !!document.querySelector('input') && !!document.body.innerText.trim()"):
                    break
                time.sleep(.1)
            else:
                raise AssertionError("New Tab did not render")
            call("Marionette:SetContext",value="chrome")
            js("Services.prefs.clearUserPref('cardbrowser.firstFlight.v1'); window.CardFlows.showTour()")
            time.sleep(.4)
            snap("intro")
            time.sleep(.4)
            snap("spiral")
            assert tour("return q('canvas.intro').width>1 && !q('.intro').hidden")
            time.sleep(.95)
            snap("departure")
            time.sleep(.6)
            snap("wordmark")
            time.sleep(1.35)
        print(tour("return [window.CardFlows?.ready,typeof window.CardFlows?.showTour,d?.open,r?.querySelector('h1')?.textContent]"))
        if not tour("return d?.open"):
            print(tour("return [r?.querySelector('link')?.href,!!r?.querySelector('link')?.sheet,r?.querySelectorAll('*').length,Services.console.getMessageArray().map(e=>e.message).filter(m=>m.includes('onboarding.js')).slice(-3)]"))
        if relaunch:
            assert tour("return !d")
            assert js("return Services.prefs.getBoolPref('cardbrowser.firstFlight.v1',false)")
            assert js("return window.CardFlows.tourColors().accent")=="#85bcff"
            assert js("return window.CardFlows.startPage.label()")=="Kivo Workspace"
            return
        assert tour("return d?.open")
        assert tour("return q('.intro').hidden && q('.art canvas')?.width===800")
        snap(0)
        for n in range(1,5):
            if n<4: tour("q('.primary').click()")
            print(tour("return q('h1').textContent"))
            if n==1:
                tour("q('.controls>button:last-child').click()")
                assert js("return !!document.querySelector('#start-picker[open]')")
                js("""document.querySelector('#start-picker .nt-grid button:nth-child(2)').click();
                  document.querySelector('#start-picker .nt-save').click()""")
                assert tour("return q('.controls>button:last-child').textContent.includes('Kivo Workspace')")
                tour("q('fieldset button:nth-of-type(2)').click();q('.controls>button').click()")
                assert js("return window.CardFlows.tourColors().accent")=="#85bcff"
                if "--start-only" in sys.argv:
                    tour("q('.skip').click()")
                    time.sleep(.6)
                    assert js("return !!document.querySelector('#kivo-start.workspace:not([hidden])')")
                    return
            if n==2:
                tour("q('.controls button').click()")
                time.sleep(.9)
                print(tour("return q('.status').textContent"))
                wizard="""const w=Array.from(Services.wm.getEnumerator(null)).find(w=>w.location.href.includes('migration-dialog-window'));
                const root=w.document.getElementById('wizard').shadowRoot;"""
                js(wizard+"""root.querySelector('#browser-profile-selector').dispatchEvent(
                    new w.MouseEvent('mousedown',{bubbles:true,button:0}));""")
                time.sleep(.5)
                popup=js(wizard+"""const list=root.querySelector('panel-list');
                    const state=[list.parentNode.state,w.getComputedStyle(list).backgroundColor,list.children.length];w.close();return state""")
                print("Import dropdown",popup)
                assert popup[0]=='open' and popup[1].startswith('rgb(') and popup[2]>0
            if n==3:
                assert tour("return q('.viewport').classList.contains('practice') && !q('.line b')")
                tour("q('.pin').click()")
                assert tour("return q('.pins').children.length===1")
                assert tour("return getComputedStyle(q('.pin'),'::before').color!==getComputedStyle(q('.pin')).backgroundColor")
                x,y=tour("const b=q('.viewport').getBoundingClientRect();return [Math.round(b.x+b.width/2),Math.round(b.y+b.height/2)]")
                call("WebDriver:PerformActions",actions=[
                    dict(type="key",id="alt",actions=[dict(type="keyDown",value="\ue00a")]),
                    dict(type="pointer",id="mouse",parameters={"pointerType":"mouse"},actions=[
                        dict(type="pointerMove",x=x,y=y,duration=0),
                        dict(type="pointerDown",button=0),
                        dict(type="pointerMove",x=x+60,y=y+35,duration=180),
                        dict(type="pointerUp",button=0)])])
                call("WebDriver:ReleaseActions")
                print(tour("return q('.board').style.transform"))
                assert tour("return q('.board').style.transform.includes('60px, 35px')")
                assert tour("q('.viewport').dispatchEvent(new WheelEvent('wheel',{altKey:true,deltaY:-100}));return q('.foot').textContent.includes('60%')")
                def wheel(delta,count=1):
                    return tour("""const card=q('article'), b=card.getBoundingClientRect();
                        for(let i=0;i<%d;i++) card.dispatchEvent(new WheelEvent('wheel',
                        {bubbles:true,altKey:true,deltaMode:1,deltaY:%d,clientX:b.x+100,clientY:b.y+70}));
                        return [q('.viewport.practice')?'Canvas':'Flows',q('.foot').textContent,card.offsetWidth]"""%(count,delta))
                assert tour("return q('.primary').hidden")
                def geometry():
                    return tour("const b=q('.viewport').getBoundingClientRect();return [b.width,b.height,b.x,b.y].map(Math.round)")
                size=geometry()
                snap(3)
                assert '5%' in wheel(3,15)[1]
                assert wheel(3)[0]=='Canvas'
                assert "100%" in wheel(-3,18)[1]
                def trackpad(delta):
                    return tour("""const card=q('article'),b=card.getBoundingClientRect();
                        for(let i=0;i<14;i++) card.dispatchEvent(new WheelEvent('wheel',
                          {bubbles:true,altKey:true,deltaMode:0,deltaY:%d,clientX:b.x+60,clientY:b.y+60}));
                        return ['Canvas',q('.foot').textContent,card.offsetWidth]"""%delta)
                assert "100%" in trackpad(-5)[1]
                time.sleep(.45)
                aligned=trackpad(-5)
                assert "Aligned" in aligned[1]
                time.sleep(.45)
                assert tour("return Math.abs(q('.aligned').getBoundingClientRect().left-q('.viewport').getBoundingClientRect().left-6)<1")
                fitted=trackpad(-5)
                assert "Fit window" in fitted[1] and fitted[2]>aligned[2]
                assert tour("return q('.fitted').offsetWidth===q('.viewport').clientWidth-12")
                assert wheel(3)==aligned
                assert "5%" in wheel(3,18)[1]
                assert wheel(3)[0]=="Canvas"
                tour("q('.tour-more').click()")
                assert tour("return q('.tour-flows').clientWidth>0")
                tour("q('.tour-flows').click()")
                time.sleep(.25)
                assert geometry()==size,(geometry(),size)
                assert tour("return q('.primary').hidden && q('small').textContent.includes('05   /   06')")
                assert wheel(-3)[0]=="Flows"
                snap(4)
            if n==4:
                assert tour("return q('.board').classList.contains('organize') && !q('.pin')")
                x,y,u,v=tour("""const [a,b]=[...r.querySelectorAll('.line article:first-child')].map(c=>c.getBoundingClientRect());
                    return [a.x+45,a.y+40,b.x+30,b.y+40].map(Math.round)""")
                call("WebDriver:PerformActions",actions=[
                    dict(type="pointer",id="mouse",parameters={"pointerType":"mouse"},actions=[
                        dict(type="pointerMove",x=x,y=y,duration=0),
                        dict(type="pointerDown",button=0),
                        dict(type="pointerMove",x=u,y=v,duration=240),
                        dict(type="pointerUp",button=0)])])
                call("WebDriver:ReleaseActions")
                assert tour("return q('.strip').children.length===2")
                tour("q('article').dispatchEvent(new MouseEvent('contextmenu'));q('.actions button').click()")
                assert tour("return q('.pins').children.length===2")
                tour("q('article').dispatchEvent(new MouseEvent('contextmenu'));q('.actions button:last-child').click();q('.actions button').click()")
                assert tour("return q('.strip').children.length===1")
                time.sleep(.35)
                assert '88%' in wheel(-3)[1]
                time.sleep(.5)
                assert geometry()==size,(geometry(),size)
                assert tour("return q('small').textContent.includes('06   /   06') && q('.pins').children.length===2")
                assert tour("const b=q('article').getBoundingClientRect(),v=q('.viewport').getBoundingClientRect();return Math.abs(b.x+b.width/2-v.x-v.width/2)<2 && Math.abs(b.y+b.height/2-v.y-v.height/2)<2")
                snap(5)
                print("PASS guided navigation and centered return", size)
                tour("q('.back').click()")
                assert tour("return !!q('.lesson.complete')")
                time.sleep(.5)
                assert '88%' in wheel(-3)[1]
                real_tabs=js("return window.gBrowser.tabs.length")
                def ctrl(key):
                    call("WebDriver:PerformActions",actions=[dict(type="key",id="keyboard",actions=[
                        dict(type="keyDown",value="\ue009"),dict(type="keyDown",value=key),
                        dict(type="keyUp",value=key),dict(type="keyUp",value="\ue009")])])
                    call("WebDriver:ReleaseActions")
                    time.sleep(.25)
                ctrl("t")
                print(tour("return [q('article.selected')?.item[1],window.gBrowser.tabs.length]"))
                assert tour("return q('article.selected').item[1]==='New card 1'")
                ctrl("k")
                assert tour("return !!q('.finder input') && !window.gURLBar.view.isOpen")
                call("WebDriver:PerformActions",actions=[dict(type="key",id="keyboard",actions=[
                    dict(type=t,value=k) for k in "new card 1" for t in ("keyDown","keyUp")])])
                call("WebDriver:ReleaseActions")
                assert tour("return q('.results').children.length===1 && q('.results button').textContent.includes('New card 1')")
                snap("search")
                ctrl("k")
                assert tour("return !q('.finder')")
                ctrl("k")
                assert js("return window.gBrowser.tabs.length")==real_tabs
                tour("q('.finder input').value='World';q('.finder input').dispatchEvent(new Event('input'));q('.results button').click()")
                assert tour("return q('article.selected').item[1]==='World clock'")
                print("PASS back, practice search and new card, real tabs unchanged")
                tour("q('.back').click();q('.back').click()")
                assert tour("return !q('.complete') && q('.pins').children.length===2")
                def press(keys):
                    actions=[dict(type=t,value=k) for k in keys for t in ("keyDown","keyUp")]
                    call("WebDriver:PerformActions",actions=[dict(type="key",id="keyboard",actions=actions)])
                    call("WebDriver:ReleaseActions")
                press("\ue014"+"="*6)
                assert tour("return !!q('.fitted')")
                press("-"*16+"\ue038")
                time.sleep(.35)
                assert tour("return q('.board').classList.contains('organize')")
                tour("q('article').focus()")
                press("\ue007")
                assert tour("return !!q('.actions')")
                press("\ue015\ue007\ue007")
                assert tour("return !!q('.lesson.complete')")
                press("=")
                assert tour("return !q('.primary').hidden && q('.viewport').classList.contains('practice')")
                print("PASS keyboard-only lessons")
                tour("q('.back').click();q('.back').click()")
                tour("q('.skip-lesson').click();q('.skip-lesson').click()")
                assert tour("return !q('.primary').hidden && q('.primary').textContent==='Open Kivo'")
            if n<3: snap(n)
        tour("q('.primary').click()")
        time.sleep(.5)
        assert tour("return !d")
        assert js("return window.CardFlows.picker.title.startsWith('Flows')")
        js("document.querySelector('#card-options').showPopover();document.querySelector('#kivo-replay').click()")
        time.sleep(.35)
        assert tour("return d.open")
        tour("q('.skip').click()")
        time.sleep(.5)
        assert tour("return !d")
    finally:
        call('Marionette:Quit',flags=['eForceQuit'])
test()
if not dev:
    time.sleep(2)
    test(True)
print('PASS')



