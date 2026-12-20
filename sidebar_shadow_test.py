"""Check the Appearance control and actual sidebar style across restarts."""
import tempfile
from pathlib import Path
from storage_test import browser, demo, wait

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
        assert js("return !toggleShadow.checked && shadow()==='none'")
        js("toggleShadow.click()")
        wait(js,"shadow().includes('40px')")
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
