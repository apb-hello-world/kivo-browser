"""Check computed SVG colors, workspace selection and narrow flow labels."""
from storage_test import demo, browser, wait
from pathlib import Path
import base64,os,tempfile,time

with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    with browser(Path(tmp)) as js:
        js("""const [a,b,c]=m.flows[0].tabs;
          const w=m.activeSpace();
          w.accent='#5588ff';
          m.flows[0].accent='#ff3311';
          const f=m.make('Entertainment');
          f.accent='#44ffaa';m.flows.push(f);
          m.flows[0].tabs.splice(2,1);f.tabs.push(c);
          m.links.set(b,{parent:m.identity(a)});
          const n={id:'first',title:'First',body:'[One](kivo:card:'+m.identity(a)+') [Two](kivo:card:'+m.identity(c)+') [Other](kivo:note:second)',x:10,y:900,w:300,h:200,space:w.id};
          m.canvasItems.all().push(n,{...n,id:'second',body:'',x:500});
          m.canvasItems.save();m.save()""")
        for i in (0,js("return m.flows.findIndex(f=>f.name==='Entertainment')")):
            js("window.gBrowser.selectedTab=m.flows["+str(i)+"].tabs[0]")
            wait(js,"m.current()===m.flows["+str(i)+"]")
            colors=js("""const view={x:0,y:0,zoom:1};
              m.drawNotes(view);
              m.drawLines(m.board().map(({t,x,y,w,h})=>[t,{x,y,w,h}]),view);
              const note=document.querySelector('.canvas-note');
              note.setAttribute('data-current','');
              return [getComputedStyle(note).borderTopColor,...Array.from(document.querySelectorAll('#connection-lines path'),p=>getComputedStyle(p).stroke)]""")
            print('Flow',i,colors)
            assert colors==['rgb(85, 136, 255)','rgb(255, 51, 17)','rgb(255, 51, 17)','rgb(68, 255, 170)','rgb(85, 136, 255)']
        js("m.openOverview()")
        wait(js,"document.querySelector('#fly .flow-tools .flow-settings')")
        time.sleep(.5)
        if os.environ.get("KIVO_HEADER_CAPTURE"):
            Path("header-check.png").write_bytes(base64.b64decode(js.call("WebDriver:TakeScreenshot",full=False)["value"]))
        for width in (1312,420,320):
            assert js("""const line=[...document.querySelectorAll('#fly .flow')].find(x=>x.flow.name==='Entertainment');
              line.style.width="""+str(width)+"""+'px';
              line.querySelector('.flow-count').textContent='12 cards';
              const box=node=>node.getBoundingClientRect();
              const cy=node=>box(node).top+box(node).height/2;
              const label=line.querySelector('.label'),name=line.querySelector('.flow-name');
              const buttons=[...label.querySelectorAll('button')];
              const icons=[...document.querySelectorAll('#fly :is(.section-add,.add-card) svg')];
              return name.scrollWidth<=name.clientWidth && name.offsetHeight<32 &&
                buttons.every(b=>box(b).right<=box(label).right+1 && Math.abs(cy(b)-cy(label))<1) &&
                icons.length>buttons.length-1 && icons.every(svg=>Math.abs(cy(svg)-cy(svg.parentElement))<.5 &&
                  Math.abs(box(svg).x+8-box(svg.parentElement).x-box(svg.parentElement).width/2)<.5)"""),width
        print('Single-line flow headers and centered section icons OK')
