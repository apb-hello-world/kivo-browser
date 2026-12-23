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
        js("""window.picker=q('#default-card-flow');window.row=picker.closest('.dialog-field');
          InspectorUtils.addPseudoClassLock(row,':hover');
          window.fits=()=>{
            const r=row.getBoundingClientRect(),p=picker.getBoundingClientRect();
            const t=row.firstChild.getBoundingClientRect();
            return p.top>=r.top+5 && p.bottom<=r.bottom-5 && p.right<=r.right-7 &&
              p.left>=r.left+7 && (p.top>=t.bottom || Math.abs(p.top+p.bottom-t.top-t.bottom)<2);
          }""")
        assert js("return fits() && picker.labels[0]===row.firstChild")
        assert js("""const button=q('#new-tab-setting'),value=button.lastElementChild;
          const arrow=getComputedStyle(button,'::after');
          return value.textContent===m.startPage.label() && arrow.maskImage.includes('kivo-chevron.svg') &&
            parseFloat(arrow.width)>=16 && button.getBoundingClientRect().right-value.getBoundingClientRect().right<44""")
        assert js("return q('#default-card-flow').value")==""
        js("""const p=q('#default-card-flow');
          p.value=inbox.id;p.onchange();
        """)
        assert js("return [m.defaultFlow()?.id===inbox.id,picker.selectedOptions[0]?.textContent]")==[True,"Projects / Incoming"]
        if os.getenv("KIVO_SHOTS"):
            Path("dist/default-flow.png").write_bytes(base64.b64decode(
                js.call("WebDriver:TakeScreenshot",full=False)["value"]))
        js("""window.oldWidth=outerWidth;window.oldHeight=outerHeight;
          picker.add(new Option('A very long workspace name / A very long flow name','long'));
          picker.value='long';picker.dispatchEvent(new window.Event('input'));window.resizeTo(480,760)""")
        wait(js, "innerWidth<=520 && fits() && row.scrollWidth<=row.clientWidth+1")
        assert js("""const field=picker.parentElement;
          return field.dataset.value===picker.selectedOptions[0].textContent &&
            field.getBoundingClientRect().top>=row.firstChild.getBoundingClientRect().bottom""")
        js("""window.resizeTo(oldWidth,oldHeight);
          InspectorUtils.removePseudoClassLock(row,':hover');
          q('#card-options').hidePopover();
          window.chosen=m.flows[1];m.foldSideFlows([chosen],false);
          window.plus=()=>Array.from(document.querySelectorAll('.side-flow')).find(h=>h.flow===chosen).nextElementSibling;
          plus().click()""")
        wait(js,"m.current()===chosen && !m.activeSpace().folded.includes(chosen.id)")
        wait(js,"m.isFitted(gBrowser.selectedTab)")
        js("q('.side-footer button').click()")
        wait(js,"m.activeSpace()===work && m.current()===inbox && m.context(gBrowser.selectedTab)===work.context")
        js("m.switchSpace(original);window.BrowserCommands.openTab()")
        wait(js,"m.current()===inbox && inbox.tabs.length===2")
        wait(js,"m.isFitted(gBrowser.selectedTab) && gBrowser.tabpanels.hasAttribute('data-page-view')")
        js("""gURLBar.value='https://example.invalid/first';gURLBar.handleCommand()""")
        wait(js,"gBrowser.currentURI.spec.includes('example.invalid/first') && m.isFitted(gBrowser.selectedTab)")
        print("PASS new tab and first address open edge to edge")
        js("""m.switchSpace(original);
          window.externalLink=()=>window.browserDOMWindow.openURI(Services.io.newURI('https://external.invalid/'),null,
            Ci.nsIBrowserDOMWindow.OPEN_NEWTAB,Ci.nsIBrowserDOMWindow.OPEN_EXTERNAL,
            Services.scriptSecurityManager.getSystemPrincipal(),null);
          externalLink()""")
        wait(js,"m.floatWindow?.document.getElementById('float-keep') && !m.floatWindow.document.getElementById('float-keep').disabled")
        assert js("return inbox.tabs.length===2 && m.context(m.floatWindow.gBrowser.selectedTab)===work.context")
        js("m.floatWindow.document.getElementById('float-keep').click()")
        wait(js,"m.current()===inbox && inbox.tabs.length===3 && m.isFitted(gBrowser.selectedTab)")
        print("PASS external Float and Keep into routed flow")
        js("""m.switchSpace(original);
          q('#card-options').showPopover();q('#external-float').click();q('#card-options').hidePopover();
          window.browserDOMWindow.openURI(Services.io.newURI('https://external.invalid/'),null,
            Ci.nsIBrowserDOMWindow.OPEN_NEWTAB,Ci.nsIBrowserDOMWindow.OPEN_EXTERNAL,
            Services.scriptSecurityManager.getSystemPrincipal(),null)""")
        wait(js,"inbox.tabs.length===4 && inbox.tabs.every(t=>m.context(t)===work.context) && m.isFitted(gBrowser.selectedTab)")
        js("""m.switchSpace(original);Services.prefs.setStringPref(m.defaultKey,'missing');
          window.previousFlow=m.current();m.newCard()""")
        assert js("return !m.defaultFlow() && m.current()===previousFlow")
        js("Services.prefs.setStringPref(m.defaultKey,inbox.id);m.save()")
        print("Explicit plus, default workspace, new tab, external link, container and stale preference passed")
    with browser(Path(temp),urls=["https://cold.invalid/start"]) as js:
        wait(js,"m.defaultFlow()?.tabs.some(t=>t.linkedBrowser.currentURI.spec.includes('cold.invalid') && m.context(t)===m.owner(m.defaultFlow()).context)")
        wait(js,"m.isFitted(gBrowser.selectedTab)")
        js("Services.prefs.clearUserPref(m.defaultKey);Services.prefs.clearUserPref('cardbrowser.float.external')")
        print("External link on cold launch passed")
    # The active automation window can be Float itself on a cold start.
    with browser(Path(temp),legacy=True,urls=["https://cold-float.invalid/start"]) as js:
        wait(js,"Array.from(Services.wm.getEnumerator('navigator:browser')).some(w=>w.CardFlows?.floatWindow?.gBrowser?.currentURI.spec.includes('cold-float.invalid/start'))")
        print("Cold launch opens an external link in Float by default")
