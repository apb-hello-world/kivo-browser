"""Check the Appearance control and actual sidebar style across restarts."""
import base64, os, tempfile, time
from pathlib import Path
from storage_test import browser, demo, wait

def shot(js,name):
    if os.getenv("KIVO_SHOTS"):
        time.sleep(.3)
        Path("dist/shadow-"+name+".png").write_bytes(base64.b64decode(
            js.call("WebDriver:TakeScreenshot",full=False)["value"]))

def appearance(js):
    js("""m.closeOverview();
      window.q=s=>document.querySelector(s);
      window.shadow=()=>getComputedStyle(q('#pins-sidebar')).boxShadow;
      q('#card-settings').click();
      q('[aria-controls=settings-appearance]').click();
      window.toggleShadow=q('#setting-sidebar-shadow');""")
    wait(js,"toggleShadow.getClientRects().length && !q('#pins-sidebar').hidden")

with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    profile=Path(tmp)/"appearance"
    with browser(profile) as js:
        appearance(js)
        assert js("""return ['#setting-sidebar-shadow','#setting-float-key','#zoom-to-flows','#confirm-close-cards'].every(s=>{
          const input=q(s),style=getComputedStyle(input);
          return input.classList.contains('kivo-check') && style.width==='17px' && style.height==='17px' && input.labels.length;
        })""")
        assert js("return !toggleShadow.checked && shadow()==='none'")
        js("toggleShadow.click()")
        wait(js,"shadow().includes('40px')")
        js("toggleShadow.scrollIntoView({block:'nearest'})")
        shot(js,"appearance")
        js("""q('#card-options').hidePopover();
          q('#pins-sidebar').dispatchEvent(new window.MouseEvent('contextmenu',
            {bubbles:true,cancelable:true,button:2,clientX:50,clientY:60}));
          window.frameShadow=q('#sidebar-options .sidebar-shadow-control');""")
        wait(js,"frameShadow?.checked && frameShadow.getClientRects().length")
        shot(js,"frame")
        js("frameShadow.click()")
        wait(js,"!toggleShadow.checked && shadow()==='none'")
        js("frameShadow.click();q('#sidebar-options').hidePopover()")
        wait(js,"toggleShadow.checked && shadow()!=='none'")
        js("Services.prefs.setCharPref('cardbrowser.navigation.side','Right')")
        wait(js,"q('#pins-sidebar').dataset.side==='Right' && shadow()!=='none'")
        js("toggleShadow.click()")
        wait(js,"shadow()==='none'")
        js("toggleShadow.click()")
    with browser(profile) as js:
        appearance(js)
        assert js("return toggleShadow.checked && shadow()!=='none'")
        js("q('#settings-appearance .reset').click()")
        wait(js,"!toggleShadow.checked && shadow()==='none'")
        print("PASS sidebar shadow default, both edges, persistence and reset")
