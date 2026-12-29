"""Check initial browser chrome and the startup cover in an isolated profile."""
import base64, tempfile, time
from pathlib import Path
from storage_test import browser, demo, wait

demo.use_staged_runtime()

with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    with browser(Path(tmp)) as js:
        wait(js,"!document.getElementById('kivo-startup')")
        js("""window.observeStartup=w=>{
          if(w===window) return;
          const d=w.document, el=d.getElementById('kivo-startup');
          window.initialCover=[el?.hasAttribute('active'),w.getComputedStyle(el).display,
            [[2,2],[w.innerWidth-4,w.innerHeight-4],[w.innerWidth/2,w.innerHeight/2]]
              .every(([x,y])=>el.contains(d.elementFromPoint(x,y)))];
          window.sampleCover=document.importNode(el,true);
          Services.obs.removeObserver(observeStartup,'browser-delayed-startup-finished');
        };
        Services.obs.addObserver(observeStartup,'browser-delayed-startup-finished');
        window.extra=OpenBrowserWindow()""")
        wait(js,"window.initialCover")
        print("delayed startup",js("return initialCover"))
        assert js("return initialCover.every(Boolean) && initialCover[1]==='grid'")
        wait(js,"extra.CardFlows?.storageReady && !extra.document.getElementById('kivo-startup')")
        js("extra.close();window.resizeTo(960,640);document.body.append(sampleCover)")
        time.sleep(.4)
        (demo.ROOT/'dist').mkdir(exist_ok=True)
        (demo.ROOT/'dist/startup-preview.png').write_bytes(base64.b64decode(js.call('WebDriver:TakeScreenshot',full=False)['value']))
        js("""sampleCover.remove();Services.prefs.setIntPref('ui.prefersReducedMotion',1)""")
        wait(js,"matchMedia('(prefers-reduced-motion: reduce)').matches")
        js("""document.body.append(sampleCover);
          window.originalModel=m;
          window.CardFlows={ready:true,startStorage(){},storageReady:false,
            redrawBoard(){this.boardDrawn=!sampleCover.isConnected;},
            refreshSidebar(){this.sideDrawn=!sampleCover.isConnected;}};
          Services.scriptloader.loadSubScript('chrome://browser/content/kivo-startup.js',window)""")
        time.sleep(.35)
        assert js("return sampleCover.isConnected && !sampleCover.getAnimations({subtree:true}).length")
        js("m.storageError='test'")
        wait(js,"!sampleCover.isConnected")
        assert js("return m.boardDrawn && m.sideDrawn")
        js("window.CardFlows=originalModel")
        print('PASS delayed startup, coverage, dismissal, reduced motion and storage error')
