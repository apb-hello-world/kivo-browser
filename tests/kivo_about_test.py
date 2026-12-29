"""Exercise the native Help menu, About and a disposable local update queue."""
import json
from pathlib import Path
import tempfile
import time
from storage_test import browser, demo, wait

demo.use_staged_runtime()
demo.PREFS+='user_pref("cardbrowser.update.test",true);\n'
with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    with browser(Path(tmp)/"profile") as js:
        js("""window.q=s=>document.querySelector(s);
          window.box=()=>q('#kivo-about');
          window.links=[];
          window.openTrustedLinkIn=(url,where)=>links.push([url,where]);
          window.resizeTo(1250,860);
          const f=Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
          f.initWithPath("""+json.dumps(tmp)+""");
          if(Services.appinfo.OS==="WINNT"){
            Services.dirsvc.get("LocalAppData",Ci.nsIFile);
            Services.dirsvc.undefine("LocalAppData");Services.dirsvc.set("LocalAppData",f);
          }""")

        def help_action(item):
            js("PanelUI.show()")
            wait(js,"q('#appMenu-popup').state==='open' && q('#appMenu-help-button2')?.clientWidth")
            time.sleep(.35)
            js("q('#appMenu-help-button2').click()")
            wait(js,f"q('#appMenu_{item}')?.clientWidth")
            time.sleep(.35)
            js(f"q('#appMenu_{item}').doCommand();PanelUI.hide()")
            wait(js,"q('#appMenu-popup').state==='closed'")

        help_action("aboutName")
        wait(js,"box()?.open && q('.ka-version').textContent.includes('Build ')")
        assert js("""return box().innerText.includes('Kivo') &&
              !box().innerText.includes('organization') && !box().innerText.includes('Firefox')""")
        if demo.EXE.name.lower()=="kivo.exe" and demo.EXE.parent.name=="runtime":
            build=(demo.EXE.parent.parent/"update.conf").read_text().split("|")[3]
            assert js("return q('.ka-version').textContent.includes("+json.dumps(build)+")")
            wait(js,"!q('#kivo-about .ka-action').disabled")
            js("q('#kivo-about .ka-action').click()")
            wait(js,"q('.ka-update p').textContent.includes('No new local build')")
            print("PASS packaged Kivo build ID and local-only update check",build)
        for item in ("privacy","terms","license"):
            js(f"q('#kivo-about footer button:nth-child({['privacy','terms','license'].index(item)+1})').click()")
            assert js(f"return box().dataset.page==='{item}' && !!box().querySelector('h2')")
            js("q('#kivo-about footer button').click()")
        js("q('#kivo-about nav button').click()")
        wait(js,"!box()")
        help_action("menu_openHelp")
        assert js("return links") == [["https://kivo-browser.app/help","tab"]]*2
        help_action("feedbackPage")
        wait(js,"box()?.open && box().dataset.page==='feedback'")
        assert js("return box().innerText.includes('beta@kivo-browser.app') && links.length===2")
        print("PASS browser Help, Kivo About, document links and unsent feedback")
