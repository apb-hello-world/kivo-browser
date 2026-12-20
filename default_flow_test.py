"""Exercise new card destinations in disposable browser chrome."""
import base64
import os
import tempfile
from pathlib import Path
from storage_test import browser, demo, wait

demo.PREFS+='user_pref("cardbrowser.navigation.behavior","Always open");\n'
with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as temp:
    with browser(Path(temp)) as js:
        js("""m.closeOverview();window.q=s=>document.querySelector(s);
          window.original=m.activeSpace();window.work=m.makeSpace("Projects");
          window.inbox=m.make("Incoming");work.flows.push(inbox);m.spaces.push(work);
          work.context=m.validContext(2);m.save();
          q('#card-options').showPopover()""")
        wait(js,"q('#default-card-flow')?.options.length>2")
        assert js("""const p=q('#default-card-flow');
          if(p.value!=='')return false;
          p.value=inbox.id;p.onchange();
          return m.defaultFlow()===inbox && p.selectedOptions[0].textContent==='Projects › Incoming'""")
        if os.getenv("KIVO_SHOTS"):
            Path("dist/default-flow.png").write_bytes(base64.b64decode(
                js.call("WebDriver:TakeScreenshot",full=False)["value"]))
        js("""q('#card-options').hidePopover();
          window.chosen=m.flows[1];m.foldSideFlows([chosen],false);
          window.plus=()=>Array.from(document.querySelectorAll('.side-flow')).find(h=>h.flow===chosen).nextElementSibling;
          plus().click()""")
        wait(js,"m.current()===chosen && !m.activeSpace().folded.includes(chosen.id)")
        js("q('.side-footer button').click()")
        wait(js,"m.activeSpace()===work && m.current()===inbox && m.context(gBrowser.selectedTab)===work.context")
        js("m.switchSpace(original);window.BrowserCommands.openTab()")
        wait(js,"m.current()===inbox && inbox.tabs.length===2")
        js("""m.switchSpace(original);
          window.browserDOMWindow.openURI(Services.io.newURI('https://external.invalid/'),null,
            Ci.nsIBrowserDOMWindow.OPEN_NEWTAB,Ci.nsIBrowserDOMWindow.OPEN_EXTERNAL,
            Services.scriptSecurityManager.getSystemPrincipal(),null)""")
        wait(js,"inbox.tabs.length===3 && inbox.tabs.every(t=>m.context(t)===work.context)")
        js("""m.switchSpace(original);Services.prefs.setStringPref(m.defaultKey,'missing');
          window.previousFlow=m.current();m.newCard()""")
        assert js("return !m.defaultFlow() && m.current()===previousFlow")
        js("Services.prefs.setStringPref(m.defaultKey,inbox.id);m.save()")
        print("Explicit plus, default workspace, new tab, external link, container and stale preference passed")
    with browser(Path(temp),urls=["https://cold.invalid/start"]) as js:
        wait(js,"m.defaultFlow()?.tabs.some(t=>t.linkedBrowser.currentURI.spec.includes('cold.invalid') && m.context(t)===m.owner(m.defaultFlow()).context)")
        print("External link on cold launch passed")
