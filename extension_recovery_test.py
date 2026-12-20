"""Optional regression with a signed 1Password XPI in a disposable profile.
Set KIVO_1PASSWORD_XPI to the package path. No user profile data is copied.
"""
import os
import tempfile
import time
from pathlib import Path
from storage_test import browser, demo, wait

xpi = Path(os.environ["KIVO_1PASSWORD_XPI"]).resolve()
with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp:
    profile = Path(tmp) / "test"
    with browser(profile) as js:
        js.call("Addon:Install", path=str(xpi), temporary=False)
        js("""CustomizableUI.addWidgetToArea(
          '_d634138d-c276-4fc8-924b-40a0ea21d284_-browser-action', 'nav-bar')""")
    with browser(profile) as js:
        js("""window.opid='{d634138d-c276-4fc8-924b-40a0ea21d284}';
          window.opButton=()=>document.querySelector('.webextension-browser-action[data-extensionid="'+opid+'"]');
          window.pressOp=button=>{
            const r=opButton().getBoundingClientRect();
            const events=button?['mousemove','mousedown','contextmenu','mouseup']:['mousemove','mousedown','mouseup'];
            for(const type of events) window.synthesizeMouseEvent(type,r.x+r.width/2,r.y+r.height/2,
              {button,clickCount:1},{isDOMEventSynthesized:true});
          }""")
        wait(js, "opButton() && WebExtensionPolicy.getByID(opid)?.extension?.backgroundState==='running'")
        js("pressOp(2)")
        wait(js, "document.getElementById('toolbar-context-menu').state==='open'")
        assert js("return !document.getElementById('kivo-restart-extension').hidden")
        js("""document.getElementById('kivo-restart-extension').doCommand();
              document.getElementById('toolbar-context-menu').hidePopup()""")
        wait(js, "document.getElementById('extension-recovery')?.open")
        js("document.querySelector('#extension-recovery button[type=submit]').click()")
        wait(js, """!document.getElementById('extension-recovery') && opButton() &&
              WebExtensionPolicy.getByID(opid)?.extension?.startupReason==='ADDON_ENABLE'""")
        print("PASS toolbar menu reloaded installed extension")
        # Simulate an unanswered action without changing the extension itself.
        time.sleep(5)
        js("""const api=gUnifiedExtensions.browserActionFor(WebExtensionPolicy.getByID(opid));
              if(api.action.getPopupUrl(gBrowser.selectedTab)) throw Error('Use a standalone test runtime without desktop integration');
              opButton().addEventListener('command',e=>{e.preventDefault();e.stopImmediatePropagation()},true);
              window.focus();pressOp(0)""")
        time.sleep(.6)
        assert js("return !document.getElementById('extension-recovery')")
        js("pressOp(0)")
        # Extra clicks must not keep restarting the recovery timer.
        start=time.monotonic()
        for _ in range(5):
            time.sleep(.4)
            js("pressOp(0)")
        wait(js, "document.querySelector('#extension-recovery')?.open")
        assert time.monotonic()-start<4
        js("document.querySelector('#extension-recovery button').click()")
        wait(js, "!document.getElementById('extension-recovery')")
        print("PASS repeated unanswered clicks and cancel")
