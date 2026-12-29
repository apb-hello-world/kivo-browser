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
          Services.prefs.setStringPref("cardbrowser.defaultFlow",inbox.id);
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
        assert js("return !Array.from(picker.options).some(o=>o.value===inbox.id) && !m.defaultFlow()")
        js("""window.homeDefault=m.flows[0];
          picker.value=homeDefault.id;picker.onchange();
        """)
        assert js("return m.defaultFlow()===homeDefault && picker.selectedOptions[0].textContent===original.name+' / '+homeDefault.name")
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
        js("q('#pins-sidebar .side-heading #new-card').click()")
        wait(js,"m.activeSpace()===original && m.current()===homeDefault")
        js("m.switchSpace(work)")
        wait(js,"m.activeSpace()===work && m.current()===inbox && m.context(gBrowser.selectedTab)===work.context")
        assert js("return m.defaultFlow()===inbox && !Services.prefs.prefHasUserValue('cardbrowser.defaultFlow')")
        js("m.switchSpace(original);window.BrowserCommands.openTab()")
        wait(js,"m.activeSpace()===original && m.current()===homeDefault && inbox.tabs.length===1")
        js("m.switchSpace(work);window.BrowserCommands.openTab()")
        wait(js,"m.current()===inbox && inbox.tabs.length===2")
        wait(js,"m.isFitted(gBrowser.selectedTab) && gBrowser.tabpanels.hasAttribute('data-page-view')")
        js("""gURLBar.value='https://example.invalid/first';gURLBar.handleCommand()""")
        wait(js,"gBrowser.currentURI.spec.includes('example.invalid/first') && m.isFitted(gBrowser.selectedTab)")
        print("PASS new tab and first address open edge to edge")
        js("""
          window.externalLink=()=>window.browserDOMWindow.openURI(Services.io.newURI('https://external.invalid/'),null,
            Ci.nsIBrowserDOMWindow.OPEN_NEWTAB,Ci.nsIBrowserDOMWindow.OPEN_EXTERNAL,
            Services.scriptSecurityManager.getSystemPrincipal(),null);
          externalLink()""")
        wait(js,"m.floatWindow?.document.getElementById('float-keep') && !m.floatWindow.document.getElementById('float-keep').disabled")
        assert js("return inbox.tabs.length===2 && m.context(m.floatWindow.gBrowser.selectedTab)===work.context")
        js("m.floatWindow.document.getElementById('float-keep').click()")
        wait(js,"m.current()===inbox && inbox.tabs.length===3 && m.isFitted(gBrowser.selectedTab)")
        print("PASS external Float and Keep into routed flow")
        js("""
          q('#card-options').showPopover();q('#external-float').click();q('#card-options').hidePopover();
          window.browserDOMWindow.openURI(Services.io.newURI('https://external.invalid/'),null,
            Ci.nsIBrowserDOMWindow.OPEN_NEWTAB,Ci.nsIBrowserDOMWindow.OPEN_EXTERNAL,
            Services.scriptSecurityManager.getSystemPrincipal(),null)""")
        wait(js,"inbox.tabs.length===4 && inbox.tabs.every(t=>m.context(t)===work.context) && m.isFitted(gBrowser.selectedTab)")
        js("""m.switchSpace(original);Services.prefs.setStringPref(m.defaultKey,'missing');
          window.previousFlow=m.current();m.newCard()""")
        assert js("return !m.defaultFlow() && m.current()===previousFlow")
        js("Services.prefs.setStringPref(m.defaultKey,inbox.id);m.save()")
        assert js("return !m.defaultFlow()")
        js("Services.prefs.setStringPref(m.defaultKey,chosen.id);m.save()")
        print("Explicit plus, default workspace, new tab, external link, container and stale preference passed")
    with browser(Path(temp),urls=["https://cold.invalid/start"]) as js:
        wait(js,"m.defaultFlow()?.tabs.some(t=>t.linkedBrowser.currentURI.spec.includes('cold.invalid') && m.context(t)===m.owner(m.defaultFlow()).context)")
        assert js("return m.activeSpace().name==='Home' && m.defaultFlow()===m.flows[1]")
        wait(js,"m.isFitted(gBrowser.selectedTab)")
        js("Services.prefs.clearUserPref(m.defaultKey);Services.prefs.clearUserPref('cardbrowser.float.external')")
        js("m.switchSpace(m.spaces.find(w=>w.name==='Projects'))")
        wait(js,"m.defaultFlow()?.name==='Incoming'")
        print("External link on cold launch passed")
        js("""window.q=s=>document.querySelector(s);
          q('#workspace-switch').click();
          q('#workspace-menu .new-space-context').click();
          q('#workspace-menu .field-list button[data-value="1"]').click();
          q('#workspace-menu form input').value='Personal';
          q('#workspace-menu form').requestSubmit()""")
        wait(js,"m.activeSpace().name==='Personal' && m.activeSpace().context===1 && m.context(gBrowser.selectedTab)===1")
        assert js("return !m.defaultFlow()")
        js("m.switchSpace(m.spaces.find(w=>w.name==='Projects'))")
        wait(js,"m.defaultFlow()?.name==='Incoming'")
        print("New workspace uses its chosen container on the first card")
    # The active automation window can be Float itself on a cold start.
    with browser(Path(temp),legacy=True,urls=["https://cold-float.invalid/start"]) as js:
        wait(js,"Array.from(Services.wm.getEnumerator('navigator:browser')).some(w=>w.CardFlows?.floatWindow?.gBrowser?.currentURI.spec.includes('cold-float.invalid/start'))")
        print("Cold launch opens an external link in Float by default")
