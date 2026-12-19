"""Frame callback pacing, compositor intervals and panel churn."""
import time

def static_sites():
    # Same tab count and preview eligibility without external scripts or network.
    import demo
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
    from threading import Thread
    class Page(BaseHTTPRequestHandler):
        def log_message(self,*args):
            pass
        def do_GET(self):
            body=b"<!doctype html><title>Test</title><style>body{padding:5vw;font:20px sans-serif}</style>"+b"<p>Static card content.</p>"*100
            self.send_response(200)
            self.send_header("Content-Type","text/html")
            self.send_header("Content-Length",str(len(body)))
            self.end_headers()
            self.wfile.write(body)
    server=ThreadingHTTPServer(("127.0.0.1",0),Page)
    Thread(target=server.serve_forever,daemon=True).start()
    demo.SITES[:]=[f"http://127.0.0.1:{server.server_port}/{i}" for i in range(len(demo.SITES))]

def zoom_burst(js):
    """Measure toolbar reuse and layout time across repeated viewport crossings."""
    js("""const m=window.CardFlows, deck=window.gBrowser.tabpanels;
      const sample=window.burst={layouts:[],bars:new Set(),mounts:0,changes:0};
      m.diagnostics={layout:ms=>sample.layouts.push(ms),event(){},move(){},input(){}};
      sample.observer=new window.MutationObserver(entries=>{
        for(const e of entries) {
          if (e.type==='attributes') sample.changes++;
          for (const node of e.addedNodes) if(node.classList?.contains('card-strip')){
            sample.bars.add(node); sample.mounts++;
          }
        }
      });
      sample.observer.observe(deck,{subtree:true,childList:true,attributes:true,
        attributeFilter:['aria-valuenow','aria-valuemin','aria-valuemax','hidden','title','disabled']});
      sample.tick=deltaY=>deck.dispatchEvent(new window.WheelEvent('wheel',{
        bubbles:true,cancelable:true,clientX:400,clientY:300,altKey:true,deltaY}));""")
    for _ in range(8):
        for delta in (192,192,192,-192,-192,-192):
            js("window.burst.tick(%d)"%delta)
            time.sleep(.07)
        time.sleep(.15)
        assert js("return window.gBrowser.tabpanels.style.getPropertyValue('--canvas-scale')")== "1"
    result=js("""const s=window.burst; s.observer.disconnect();
      const times=s.layouts.sort((a,b)=>a-b);
      return {mounts:s.mounts,distinctHeaders:s.bars.size,attributes:s.changes,layouts:times.length,
        totalMs:times.reduce((a,b)=>a+b,0),medianMs:times[Math.floor(times.length/2)],
        p95Ms:times[Math.floor(times.length*.95)]}""")
    print("Zoom burst",result)
    assert result["mounts"]>20 and result["layouts"]>=40
    assert result["distinctHeaders"]<=js("return window.gBrowser.visibleTabs.length")
    assert js("""return [...document.querySelectorAll('.live-card')].every(panel=>
      panel.querySelectorAll(':scope > .card-strip').length===1 &&
      panel.querySelectorAll(':scope > .card-grip').length===4)""")

def measure(js,call,press):
    def start():
        js("""const d=window.gBrowser.tabpanels;
          const s=window.perfSample={record:window.windowUtils.startFrameTimeRecording(),times:[],handoff:0,translate:0,other:0,changes:0};
          s.inputs=0;s.textures=0;
          s.count=()=>s.inputs++;
          window.addEventListener("pointermove",s.count,true);
          const tick=()=>{
            if(s.stop) return;
            s.times.push(performance.now());
            window.requestAnimationFrame(tick);
          };
          window.requestAnimationFrame(tick);
          s.observer=new window.MutationObserver(entries=>{
            for(const m of entries) {
              if(m.type==='childList'){s.changes++;if(m.addedNodes[0]?.classList?.contains('pan-frame'))s.textures++;}
              else if(m.target.style.translate) {
                s.translate++;
                const elapsed=window.performance.now()-s.begin;
                if(elapsed<500) s.first++;
                if(elapsed>=1000 && elapsed<1500) s.later++;
              }
              else s.other++;
            }
          });
          const overview=document.getElementById("fly");
          if(overview){
            s.flyObserver=new window.MutationObserver(()=>{
              s.handoff=Math.max(s.handoff,overview.querySelectorAll(":scope > .preview canvas").length);
            });
            s.flyObserver.observe(overview,{childList:true});
          }
          s.observer.observe(d,{subtree:true,attributes:true,attributeFilter:['style'],childList:true});""")
    def report(label):
        # Exclude the idle interval before recording started.
        print(label, js("""const s=window.perfSample;
          window.removeEventListener("pointermove",s.count,true);
          s.stop=true;s.observer.disconnect();s.flyObserver?.disconnect();
          const intervals=window.windowUtils.stopFrameTimeRecording(s.record).slice(1).sort((a,b)=>a-b);
          const t=s.times, dt=t.slice(1).map((v,i)=>v-t[i]).sort((a,b)=>a-b);
          const q=n=>Math.round(dt[Math.floor((dt.length-1)*n)]*10)/10;
          return {previewMoves:s.handoff,presented:intervals.length,present95:intervals.length?Math.round(intervals[Math.floor((intervals.length-1)*.95)]*10)/10:null,
              presentOver33:intervals.filter(x=>x>33.4).length,frames:t.length,p50:q(.5),p95:q(.95),worst:q(1),over33:dt.filter(x=>x>33.4).length,
              textures:s.textures,translations:s.translate,first500:s.first,secondHalfAfter1s:s.later,
              styles:s.other,tree:s.changes,live:document.querySelectorAll('.live-card').length}"""))
    def wheel(delta,target):
        js("""const node=document.querySelector('"""+target+"""'),r=node.getBoundingClientRect();
          node.dispatchEvent(new window.WheelEvent('wheel',{bubbles:true,cancelable:true,
          clientX:r.x+r.width/2,clientY:r.y+r.height/2,altKey:true,deltaY:"""+str(delta)+"""}))""")
    def drag(label):
        time.sleep(.1)
        print(label,"scale",js("return window.gBrowser.tabpanels.style.getPropertyValue('--canvas-scale')"))
        start()
        call("WebDriver:PerformActions",actions=[dict(type="key",id="mods",actions=[dict(type="keyDown",value="\ue00a")])])
        actions=[dict(type="pointerMove",duration=0,x=420,y=400,origin="viewport"),dict(type="pointerDown",button=0)]
        for x,y in [(1080,640),(420,400),(1080,640),(420,400)]:
            actions.append(dict(type="pointerMove",duration=500,x=x,y=y,origin="viewport"))
        actions.append(dict(type="pointerUp",button=0))
        call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",parameters={"pointerType":"mouse"},actions=actions)])
        call("WebDriver:PerformActions",actions=[dict(type="key",id="mods",actions=[dict(type="keyUp",value="\ue00a")])])
        report(label)
        time.sleep(.15)
        assert js("return !window.gBrowser.tabpanels.style.translate && !window.gBrowser.tabpanels.parentElement.hasAttribute('panning')")
    print("renderer",js("return [Services.appinfo.OS,Services.appinfo.is64Bit,window.devicePixelRatio]"))
    press('F8')
    time.sleep(2)
    start()
    wheel(-100,"#fly-card-5 .preview")
    time.sleep(.65)
    report('Fly to live')
    time.sleep(1)
    assert js("return !document.querySelector('#fly') && window.gBrowser.selectedTab===window.gBrowser.visibleTabs[5]")
    import sys
    if "--burst" in sys.argv:
        if "--startup" in sys.argv:
            wheel(-192,".live-card[data-current] .card-site")
            time.sleep(1.5)
        # Exercise the browser event path above the WebDriver action tick rate.
        # Send short batches of mouse samples on a 4 ms timer for 7.5 seconds.
        compare="--compare" in sys.argv
        for trial in range(8 if compare else 2):
            if compare:
                warm=trial%4 in [1,2]
                js("Services.prefs.setBoolPref('cardbrowser.preparePan',"+str(warm).lower()+");window.CardFlows.preparePan()")
                time.sleep(1.15)
            print("prepared before drag",js("return window.CardFlows.readyFrames?.()??0"))
            start()
            js("""const u=window.windowUtils, start=performance.now();
              const duration=DURATION;
              Object.assign(window.perfSample,{begin:start,first:0,later:0});
              let x=700,y=470;
              const send=type=>window.synthesizeMouseEvent(type,x,y,{button:0,buttons:type==="mouseup"?0:1,modifiers:u.MODIFIER_ALT,clickCount:1},{isDOMEventSynthesized:true});
              send("mousedown");
              const timer=window.setInterval(()=>{
                const elapsed=performance.now()-start;
                for(let i=0;i<3;i++){
                  x=700+Math.round(295*Math.sin((elapsed+i)/269));
                  y=470+Math.round(195*Math.sin((elapsed+i)/433));
                  send("mousemove");
                }
                if(elapsed>duration*.4 && !window.frameCheck){
                  const list=[...document.querySelectorAll('.pan-frame')];
                  window.frameCheck=[list.length,list.every(c=>{
                    const b=c.parentNode.querySelector("browser[type=content]");
                    const a=c.getBoundingClientRect(), r=b.getBoundingClientRect();
                    return b!==window.gBrowser.selectedBrowser && c.width>0 && c.height>0 &&
                      Math.abs(a.x-r.x)<2 && Math.abs(a.y-r.y)<2 &&
                      Math.abs(a.width-r.width)<2 && Math.abs(a.height-r.height)<2;
                  })];
                }
                if(elapsed>duration){window.clearInterval(timer);x=700;y=470;send("mousemove");send("mouseup");}
              },4);""".replace("DURATION","2200" if compare else "7500"))
            time.sleep(2.55 if compare else 8.2)
            report("burst "+str(trial))
            held,aligned=js("const check=window.frameCheck;window.frameCheck=null;return check")
            print("input count",js("return window.perfSample.inputs"),"held frames",held,"aligned",aligned)
            assert held>0 and aligned
            assert js("return !document.querySelector('.pan-frame,[data-pan-frame]')")
        return
    drag('zoomed')
    drag('repeat')
    js("document.querySelector('#canvas-controls button').click()")
    time.sleep(.5)
    drag('100%')
