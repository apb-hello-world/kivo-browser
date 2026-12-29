"""Check native chrome new-card layouts using a disposable Kivo profile."""
from pathlib import Path
import base64, os, tempfile, time
from storage_test import browser, demo, wait, run

demo.use_staged_runtime()

def shot(js, name):
    if os.getenv("KIVO_SHOTS"):
        Path("dist/start-"+name+".png").write_bytes(base64.b64decode(
            js.call("WebDriver:TakeScreenshot",full=False)["value"]))

with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    profile=Path(tmp)/"start"
    with browser(profile) as js:
        run(js,"""const {PlacesUtils:p}=ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs');
          const {libraryReady}=ChromeUtils.importESModule('chrome://browser/content/LibraryStore.sys.mjs');
          const book=await p.bookmarks.insert({parentGuid:p.bookmarks.unfiledGuid,
            url:"https://reading.invalid/article",title:"Read this article"});
          (await libraryReady).meta[book.guid]={later:true};""")
        js("""window.q=s=>document.querySelector(s);m.closeOverview();m.newCard()""")
        time.sleep(1)
        print(js("""return [window.gBrowser.currentURI.spec,document.activeElement.id,
          window.gBrowser.tabpanels.hasAttribute('data-page-view'),q('#kivo-start')?.className,
          Services.console.getMessageArray().filter(x=>/new-tab.js|live-cards.js|new-tab.css/.test(x.message)).slice(-4).map(x=>x.message.slice(0,210))]"""))
        for i,name in enumerate(["quiet","workspace","focus","palette"]):
            if i:
                js("q('.nt-edit').click()")
                if i==1: shot(js,"picker")
                js(f"q('#start-picker .nt-grid button:nth-child({i+1})').click();q('.nt-save').click();window.gURLBar.select()")
            time.sleep(.45)
            shot(js,name)
            wait(js,f"q('#kivo-start.{name}:not([hidden])') && q('#urlbar-container[data-start]')")
            assert js("""const go=q('.nt-go'),svg=go.querySelector('svg');
              const b=go.getBoundingClientRect(),s=svg.getBoundingClientRect();
              return go.getAttribute('aria-label')==='Open' && s.width>=20 &&
                Math.abs(s.left+s.right-b.left-b.right)<1 && Math.abs(s.top+s.bottom-b.top-b.bottom)<1""")
            print(name,js("""const r=s=>q(s).getBoundingClientRect();
                return [r('.nt-line').top,r('#urlbar-input').top,r('.nt-line').bottom,q('.nt-lists')?.textContent]"""))
            assert js("""const a=q('#urlbar-input').getBoundingClientRect(),b=q('.nt-line').getBoundingClientRect();
              return a.top>b.top && a.bottom<b.bottom && a.width>100 && a.right<b.right""")
            js("q('#card-destination').click()")
            wait(js,"q('#card-destinations:popover-open button')")
            js("q('#card-destinations button').click()")
            if name=="workspace":
                wait(js,"q('.nt-lists')?.textContent.includes('Read this article')")
                js("q('.nt-lists button.nt-row').click()")
                wait(js,"window.gBrowser.currentURI.spec==='https://reading.invalid/article'")
                wait(js,"q('#kivo-start').hidden")
                js("m.newCard()")
                wait(js,"q('#kivo-start.workspace:not([hidden])')")
            if name=="quiet":
                js("q('.nt-quick button:nth-child(2)').click()")
                wait(js,"q('#kivo-start').hidden && !window.gBrowser.tabpanels.hasAttribute('data-page-view')")
                js("m.newCard()")
                wait(js,"q('#kivo-start.quiet:not([hidden])')")
        js("""q('#card-settings').click();q('[aria-controls=settings-general]').click();
            q('#new-tab-setting').click();q('#start-picker .nt-grid button:last-child').click();
            q('#start-picker input').value='file:///invalid';q('.nt-save').click()""")
        assert js("return !!q('#start-picker[open] [role=alert]').textContent")
        js("""q('#start-picker input').value='https://example.invalid/custom';q('.nt-save').click();
            q('#card-options').hidePopover();m.newCard()""")
        wait(js,"window.gBrowser.currentURI.spec==='https://example.invalid/custom'")
        wait(js,"!q('#kivo-start:not([hidden])')")
    with browser(profile) as js:
        assert js("return m.startPage.customURL()==='https://example.invalid/custom'")
    print("New tab designs and custom URL passed")
