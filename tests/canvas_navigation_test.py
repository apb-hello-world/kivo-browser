"""Canvas gesture routing in a disposable Kivo profile."""
from storage_test import demo,browser,wait
from pathlib import Path
import sys,tempfile,time

if sys.platform=="darwin":
    demo.EXE=demo.ROOT/"Kivo.app/Contents/MacOS/Kivo"
demo.SITES=["https://example.invalid/"+str(i) for i in range(5)]
demo.PREFS+='user_pref("cardbrowser.firstFlight.v1",true);\n'
with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as t,browser(Path(t)/"profile") as js:
    time.sleep(.6)
    js("""window.q=s=>document.querySelector(s);
      window.deck=gBrowser.tabpanels;
      window.resetView=()=>m.restoreCamera({zoom:.4,x:-200,y:-200});
      window.scrollAt=(el,deltaX,deltaY,props={})=>{
        const r=deck.getBoundingClientRect();
        return !el.dispatchEvent(new WheelEvent("wheel",{bubbles:true,cancelable:true,deltaX,deltaY,
          clientX:r.x+200,clientY:r.y+200,...props}));
      };
      window.cmd=key=>document.documentElement.dispatchEvent(new KeyboardEvent('keydown',
        {bubbles:true,cancelable:true,key,code:'Key'+key,altKey:true,shiftKey:true}));
      resetView()""")
    wait(js,"!q('#canvas-hand').hidden && m.camera().zoom===.4")
    time.sleep(.3)
    assert js("""return !scrollAt(gBrowser.selectedBrowser,2,5) && !scrollAt(gBrowser.selectedBrowser,0,5,{ctrlKey:true})""")
    assert js("""return scrollAt(deck,12,8) && scrollAt(gBrowser.selectedBrowser,4,2) &&
       m.camera().x===-160 && m.camera().y===-175 && m.camera().zoom===.4""")
    time.sleep(.35)
    assert js("return q('.canvas-input-layer').hidden && !scrollAt(gBrowser.selectedBrowser,0,5)")
    js("cmd('V')")
    time.sleep(.25)
    assert js("return m.camera().x===-200 && m.camera().y===-200")
    assert js("""scrollAt(deck,0,-10,{ctrlKey:true});
       const c=m.camera();return c.zoom>.4 && Math.abs(c.x+200/c.zoom-300)<.01""")
    time.sleep(.3)
    # A wheel notch at half speed no longer cancels the entire preceding pinch.
    assert js("""const before=m.camera().zoom;
       return scrollAt(deck,0,3,{deltaMode:1}) &&
         Math.abs(m.camera().zoom-before*Math.exp(-3*32*.0018*.5))<1e-6""")
    js("resetView()")
    time.sleep(.3)
    assert js("return scrollAt(gBrowser.selectedBrowser,3,6,{altKey:true}) && m.camera().x===-192.5")
    time.sleep(.3)
    print('PASS pan, momentum tail, page routing, previous view, centered pinch, wheel and modifier')
    x,y=js("const r=deck.getBoundingClientRect();return [Math.round(r.x)+30,Math.round(r.y)+30]")
    def drag(button):
        js.call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",parameters={"pointerType":"mouse"},actions=[
            dict(type="pointerMove",x=x,y=y,duration=0),dict(type="pointerDown",button=button),
            dict(type="pointerMove",x=x+40,y=y+25,duration=160),dict(type="pointerUp",button=button)])])
        time.sleep(.25)
    def space(down):
        js.call("WebDriver:PerformActions",actions=[dict(type="key",id="kbd",actions=[
            dict(type="keyDown" if down else "keyUp",value=" ")])])
    js("resetView()")
    time.sleep(.25)
    drag(1)
    assert js("return m.camera().x===-300 && m.camera().y===-262.5"),js("return m.camera()")
    js("q('#canvas-hand').click()")
    drag(0)
    assert js("return m.handActive() && m.camera().x===-400")
    js("cmd('H')")
    assert js("return !m.handActive()")
    space(True)
    print('Space',js("return [m.handActive(),document.activeElement.localName,window.windowUtils.IMEStatus]"))
    assert js("return m.handActive()")
    drag(0)
    space(False)
    assert js("return !m.handActive() && m.camera().x===-500")
    js("resetView();gBrowser.selectedBrowser.focus()")
    time.sleep(.35)
    def content(code):
        js.call("Marionette:SetContext",value="content")
        try:return js.call("WebDriver:ExecuteScript",script=code,args=[],newSandbox=True)["value"]
        finally:js.call("Marionette:SetContext",value="chrome")
    content("""const a=document.createElement('textarea');a.id='typing-test';document.body.prepend(a);a.focus()""")
    time.sleep(.3)
    space(True)
    print('Typing',js("return [m.handActive(),window.windowUtils.IMEStatus]"))
    space(False)
    assert content("return document.getElementById('typing-test').value")==" "
    content("document.getElementById('typing-test').remove()")
    x,y=js("""const r=gBrowser.selectedBrowser.getBoundingClientRect();
      return [Math.round(r.x+70),Math.round(r.y+60)]""")
    print("Real page",x,y,js("return m.camera()"))
    drag(1)
    print("After middle",js("return m.camera()"))
    assert js("return m.camera().x < -240")
    js("""const strip=q('.live-card:not(.card-out) .card-strip');
      strip.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,shiftKey:true,isPrimary:true}));
      cmd('S')""")
    time.sleep(.3)
    selection_zoom=js("return m.camera().zoom")
    assert selection_zoom>.4,selection_zoom
    js("cmd('W')")
    time.sleep(.3)
    assert js("return m.camera().zoom")<selection_zoom
    js("""const strip=q('.live-card:not(.card-out) .card-strip');window.t=strip.cardTab;
      strip.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true}))""")
    wait(js,"m.isFitted(t)")
    print("PASS middle drag, hand tool, Space drag, workspace fit and double click")
