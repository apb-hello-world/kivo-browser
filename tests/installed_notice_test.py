"""Local website integration. Only uses temporary Kivo profiles."""
import json, tempfile
from pathlib import Path
from storage_test import browser, wait, demo

tag=json.loads((demo.ROOT/"docs/updates.json").read_text(encoding="utf8"))[0]["tag"]
demo.SITES=[]
demo.PREFS+='user_pref("cardbrowser.firstFlight.v1",true);\nuser_pref("cardbrowser.update.test",true);\n'
row="document.querySelector('.kl-installed')"
with tempfile.TemporaryDirectory(dir=demo.ROOT/'dist',ignore_cleanup_errors=True) as tmp:
    profile=Path(tmp)/'upgrade'
    with browser(profile) as js:
        wait(js,row)
        assert not js("return Array.from(gBrowser.tabs).some(t=>t.linkedBrowser.currentURI.spec.includes('/updates#'))")
        js(row+".querySelector('.kl-row button').click()")
        wait(js,f"gBrowser.selectedBrowser.currentURI.spec.endsWith('/updates#{tag}')")
        wait(js,"gBrowser.selectedBrowser.contentTitle.includes('Kivo')")
        assert js("return !!m.peek && gBrowser.selectedTab.kivoTemporary && !m.find(gBrowser.selectedTab)")
        js.call("Marionette:SetContext",value="content")
        handles=js.call("WebDriver:GetWindowHandles")
        js.call("WebDriver:SwitchToWindow",handle=handles[-1])
        wait(js,"document.querySelector('nav [aria-current]')?.hash===location.hash")
        js.call("Marionette:SetContext",value="chrome")
        assert not js("return !!"+row)
    with browser(profile) as js:
        assert not js("return !!"+row)
    with browser(Path(tmp)/'dismiss') as js:
        wait(js,row)
        js(row+".querySelector('.kl-row button:last-child').click()")
        wait(js,"!"+row)
        assert not js("return gBrowser.selectedBrowser.currentURI.spec.includes('/updates#')")
print('PASS opt-in release card, relaunch and dismissal')
