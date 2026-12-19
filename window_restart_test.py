"""Restart with two shared views, both activated and still lazy."""
from storage_test import browser, wait, demo, run
from pathlib import Path
import tempfile, time

count = "Services.wm.getEnumerator('navigator:browser')"
with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    profile=Path(tmp)
    for cycle in range(3):
        with browser(profile) as js:
            time.sleep(.8)
            windows=js("return Array.from("+count+").length")
            ids=js("return m.flows[0].tabs.map(t=>m.identity(t)).sort()")
            print("launch",cycle,"windows",windows,"cards",len(ids))
            assert windows==1
            if cycle==0:
                original=ids
            else:
                assert ids==original
                assert js("""return ChromeUtils.importESModule('moz-src:///browser/components/sessionstore/SessionStore.sys.mjs')
                    .SessionStore.getClosedWindowData().some(w=>w.tabs.length>=3)""")
            if cycle==2:
                # Earlier Preview 29 builds wrote identical tab IDs without
                # a shared-view marker. Keep independent legacy windows intact.
                run(js,"""
                    const store=ChromeUtils.importESModule('moz-src:///browser/components/sessionstore/SessionStore.sys.mjs').SessionStore;
                    const state=JSON.parse(store.getBrowserState());
                    const first=state.windows[0];
                    delete first.extData['kivo-shared-view'];
                    state.selectedWindow=0;
                    state.windows.push(JSON.parse(JSON.stringify(first)));
                    for(const suffix of ['same','different']) {
                        if(suffix==='different') state.windows[1].tabs[0].extData['cardbrowser-page-id']=crypto.randomUUID();
                        await IOUtils.writeUTF8(PathUtils.join(PathUtils.profileDir,suffix),JSON.stringify(state),{compress:true});
                    }
                """)
                break
            js("window.two=window.OpenBrowserWindow()")
            wait(js,"window.two?.CardFlows?.storageReady")
            if cycle==0:
                js("window.two.CardFlows.closeOverview();window.two.gBrowser.selectedTab=window.two.CardFlows.flows[0].tabs[1]")
            time.sleep(.8)
            assert js("return Array.from("+count+").length")==2
    for suffix,expected in [('same',1),('different',2)]:
        (profile/suffix).replace(profile/'sessionstore.jsonlz4')
        with browser(profile) as js:
            time.sleep(1)
            actual=js("return Array.from("+count+").length")
            print("legacy",suffix,actual)
            assert actual==expected
