"""Exercise viewport fitting and extension windows in a disposable profile."""
from pathlib import Path
import json, tempfile, time
from storage_test import browser, demo, run, wait

demo.PREFS += 'user_pref("cardbrowser.navigation.behavior", "Always open");\n'
with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp:
    path = Path(tmp)
    with browser(path) as js:
        js("""m.closeOverview(); window.resizeTo(1350,850); m.organize();
            window.subject=m.flows[0].tabs[1];
            m.widths.set(subject,2100); m.heights.set(subject,1200);
            m.togglePin(subject);m.toggleFavorite(subject);""")
        wait(js, "document.querySelector('#card-shortcuts button') && gBrowser.tabpanels.clientWidth<window.innerWidth")

        def check():
            wait(js, "m.isFitted(subject) && m.mounted(subject)")
            time.sleep(.35)
            assert js("""const d=gBrowser.tabpanels.getBoundingClientRect();
                const r=subject.linkedBrowser.getBoundingClientRect();
                return r.width>d.width-50 && r.left>=d.left && r.right<=d.right+1 &&
                    r.height>d.height-100 && r.bottom<=d.bottom+1 &&
                    m.widths.get(subject)===2100 && m.heights.get(subject)===1200""")

        js("document.querySelector('#card-shortcuts button').click()")
        check()
        js("window.resizeTo(1060,720)")
        check()
        js("m.toggleFit()")
        wait(js,"document.querySelector('.live-card[data-current] .card-align')?.clientWidth")
        js("document.querySelector('.live-card[data-current] .card-align').click()")
        check()
        js("m.jumpCard(m.flows[0].tabs[0]);m.togglePageSleep(subject)")
        wait(js,"subject.hasAttribute('pending')")
        js("[...document.querySelectorAll('#pins-sidebar .nav-card')].find(b=>b.cardTab===subject).click()")
        check()
        print("PASS favorite, resize, Align and sleeping sidebar card")

        addon=path/'test-addon'
        addon.mkdir()
        (addon/'manifest.json').write_text(json.dumps({
            "manifest_version":2,"name":"Window test","version":"1",
            "background":{"scripts":["background.js"]},"browser_action":{}
        }))
        (addon/'page.html').write_text('<title>Extension test</title>')
        (addon/'background.js').write_text("""
            browser.browserAction.onClicked.addListener(async()=>{
              const url=browser.runtime.getURL('page.html');
              await browser.tabs.create({url});
              await browser.windows.create({type:'popup',url});
            });
        """)
        run(js, """const {AddonManager}=ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
            const f=Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile);
            f.initWithPath("""+json.dumps(str(addon))+""");
            const a=await AddonManager.installTemporaryAddon(f);
            window.widget=a.id.toLowerCase().replace(/[^a-z0-9_-]/g,'_')+'-browser-action';
            window.CustomizableUI.addWidgetToArea(widget,'nav-bar');""")
        js("m.restoreCamera({x:3000,y:2500,zoom:.14})")
        wait(js,"m.camera().zoom===.14 && document.getElementById(widget)?.querySelector('toolbarbutton')")
        js("document.getElementById(widget).querySelector('toolbarbutton').click()")
        wait(js,"gBrowser.currentURI.scheme==='moz-extension' && m.isFitted(gBrowser.selectedTab)")
        wait(js,"Array.from(Services.wm.getEnumerator('navigator:browser')).some(w=>w!==window && w.gBrowserInit?.delayedStartupFinished && !w.CardFlows && w.gBrowser.currentURI.scheme==='moz-extension')")
        print("PASS extension page and independent popup")
