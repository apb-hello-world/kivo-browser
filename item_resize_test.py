"""Drag all eight handles on real notes, files and images at two zoom levels."""
from pathlib import Path
import tempfile,time
from storage_test import browser, demo, run, wait

demo.PREFS+='user_pref("cardbrowser.gridSnap",false);\n'
with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    with browser(Path(tmp)) as js:
        run(js,"""m.closeOverview();window.resizeTo(1450,950);
          const c=document.createElement("canvas");c.width=400;c.height=200;
          const blob=await new Promise(resolve=>c.toBlob(resolve));
          await m.files.add([new window.File([blob],"sample.png",{type:"image/png"}),new window.File(["abc"],"sample.txt")]);
          m.canvasItems.all().push({id:"sample",title:"note",body:"sample",space:m.activeSpace().id,w:400,h:300,x:0,y:0});
          m.canvasItems.save();""")
        for z in (1,.25):
            for index,kind in enumerate(('note','sample.txt','sample.png')):
                js(f"""window.item=m.noteBoxes().find(n=>n.title==='{kind}');
                  Object.assign(item,{{x:-2000-3000*{index},y:-2000,w:400,h:item.asset?.ratio?244:300}});
                  m.canvasItems.save();m.restoreCamera({{zoom:{z},x:item.x-120/{z},y:item.y-120/{z}}});""")
                wait(js,"[...document.querySelectorAll('.canvas-note')].some(el=>el.note===item)")
                time.sleep(.15)
                for side in ('nw','n','ne','w','e','sw','s','se'):
                    x,y,hit=js(f"""const node=[...document.querySelectorAll('.canvas-note')].find(el=>el.note===item),
                      g=node.querySelector('[data-side="{side}"]'),r=g.getBoundingClientRect(),
                      x=Math.round(r.x+r.width/2),y=Math.round(r.y+r.height/2);
                      return [x,y,document.elementFromPoint(x,y)?.dataset.side]""")
                    assert hit==side,(kind,z,side,x,y,hit)
                    dx=-1 if 'w' in side else int('e' in side)
                    dy=-1 if 'n' in side else int('s' in side)
                    def rect():
                        return js("return [item.x,item.y,item.w,item.h]")
                    a,b,w,h=rect()
                    js.call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",parameters={"pointerType":"mouse"},actions=[
                        dict(type="pointerMove",x=x,y=y),dict(type="pointerDown",button=0),
                        dict(type="pointerMove",x=x+8*dx,y=y+8*dy,duration=65),dict(type="pointerUp",button=0)])])
                    time.sleep(.06)
                    u,v,W,H=rect()
                    assert (u-a)*2==(w-W)*(1-dx) and (v-b)*2==(h-H)*(1-dy),(side,kind,rect())
                    if kind=='sample.png':
                        assert W>w and H>h and W==2*(H-44),(side,rect())
                    else:
                        assert (W-w)*z==8*abs(dx) and (H-h)*z==8*abs(dy),(side,rect())
                print("PASS all handles",kind,z)
