"""Canvas gesture routing in a disposable Kivo profile."""
from storage_test import demo,browser,wait
from pathlib import Path
import tempfile,time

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
    assert js("""scrollAt(deck,0,-10.25,{ctrlKey:true});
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
    assert js("""
        const [parent,child]=m.flows[0].tabs;
        if(!m.connect(parent,child,true))return false;
        parent.label='Inbox '+ 'long-address'.repeat(40);
        m.openLinks(child,q('.side-flow'));
        const box=q('#connections-menu'), link=box.querySelector('.edge-row button');
        const remove=link.nextElementSibling, details=box.querySelector('details');
        const inside=()=>box.scrollWidth<=box.clientWidth &&
          remove.getBoundingClientRect().right<=box.getBoundingClientRect().right;
        const ok=inside() && link.scrollWidth>link.clientWidth && remove.offsetWidth>0;
        details.open=true;
        const expanded=inside();
        box.hidePopover();
        return ok && expanded;
    """)
    print("PASS long parent title, visible remove button and no horizontal overflow")
    if js("return Services.appinfo.OS==='Darwin'"):
        for target, modifiers in [('deck',''),('deck','ctrlKey:true'),('gBrowser.selectedBrowser','altKey:true'),
                                  ('gBrowser.selectedBrowser','altKey:true,ctrlKey:true')]:
            js("m.restoreCamera({zoom:.05,x:0,y:0})")
            time.sleep(.25)
            assert js(f"""return scrollAt({target},0,-120,{{deltaMode:1,{modifiers}}}) &&
                m.camera().zoom>.05 && m.camera().zoom<.06""")
        js("m.restoreCamera({zoom:.05,x:0,y:0})")
        time.sleep(.25)
        assert js("""return scrollAt(deck,0,-500,{ctrlKey:true}) && m.camera().zoom>.05 && m.camera().zoom<.06""")
        js("resetView()")
        time.sleep(.25)
        for mods in ['altKey:true','ctrlKey:true,altKey:true','ctrlKey:true']:
            js("m.restoreCamera({zoom:.05,x:0,y:0})")
            time.sleep(.25)
            assert js(f"""return scrollAt(deck,0,-1,{{{mods}}}) &&
                Math.abs(m.camera().zoom-.05*Math.exp(96*.0018*.5))<1e-6"""),mods
        assert js("""const input=m.canvasInput,clock={};
          const tick=(deltaY,t)=>{
            const e={deltaX:0,deltaY,deltaMode:0,ctrlKey:true};
            const intent=input.wheelIntent(e,{background:true});
            return intent.magnify && !intent.pinch && input.wheelTicks(clock,e,intent,t)===1;
          };
          return tick(-14,0) && Array.from({length:80},(_,i)=>-Math.ceil((80-i)*14/80))
            .every((dy,i)=>!tick(dy,8.5*(i+1))) && tick(-14,690) && tick(1,700) && tick(1,780)
            && input.wheelIntent({deltaX:0,deltaY:-.25,deltaMode:0,ctrlKey:true},{background:true}).pinch""")
        print("PASS Mac mouse wheel, Option, Control, burst suppression, pinch and accelerated zoom")
        # A measured fast Option turn. Each sample contributes, including
        # the declining half that used to be discarded as Control momentum.
        assert js("""const input=m.canvasInput;
          const flick=[1,1,1,1,2,3,4,4,3,5,4,4,5,5,4,5,4,5,5,4,5,4,5,4,4,4,2,3,2,2,1,1,2,1,1,1];
          function distance(speed,samples,spacing){
            Services.prefs.setIntPref("cardbrowser.wheelStep",speed);
            const clock={};
            return samples.reduce((total,deltaY,i)=>{
              const e={deltaX:0,deltaY,deltaMode:0,altKey:true,ctrlKey:false};
              const intent=input.wheelIntent(e,{background:true});
              const ticks=input.wheelTicks(clock,e,intent,i*spacing);
              const d=input.wheelDelta(e,deltaY,intent.pinch,ticks);
              if(!intent.magnify || intent.pan || d<=0)throw Error("Dropped Option motion");
              return total+d;
            },0);
          }
          try {
            const normal=distance(50,flick,9);
            return normal===48*(1+111/24) && distance(200,flick,9)===normal*4 &&
              distance(50,[1,1,1,1,1],35)===5*48;
          } finally { Services.prefs.clearUserPref("cardbrowser.wheelStep"); }""")
        print("PASS Mac fast Option flick, successive clicks and speed scaling")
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
