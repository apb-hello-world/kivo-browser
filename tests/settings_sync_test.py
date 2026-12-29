"""Settings exchange between isolated desktops and a mobile-format peer."""
import json, tempfile
from pathlib import Path
from storage_test import browser, demo, run, wait

demo.use_staged_runtime()

def sync(js, expr="m.folderSync.sync()"):
    wait(js, "idle()")
    assert run(js, "return await " + expr), js("return m.folderSync.status")

def read(js):
    return run(js, """return [p.getBoolPref('cardbrowser.gridSnap',true),
        theme().accent,theme().surface,await m.syncOptions.search()]""")

with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as temp:
    root = Path(temp)
    folder = root / "vault"
    folder.mkdir()
    connect = "m.folderSync.connect(" + json.dumps(str(folder)) + ",'temporary passphrase',false,()=>true)"
    with browser(root / "desktop") as a, browser(root / "laptop") as b:
        for js in (a,b):
            js("""window.p=Services.prefs;
                window.idle=()=>!document.querySelector('#sync-provider-settings').disabled;
                window.theme=()=>JSON.parse(p.getStringPref('cardbrowser.settings.v1','{}'));
                window.setTheme=colors=>p.setStringPref('cardbrowser.settings.v1',JSON.stringify({...theme(),...colors}));
                p.setStringPref('kivo.localSync.library','off');
                p.setBoolPref('kivo.localSync.history',false);
                window.ss=ChromeUtils.importESModule('moz-src:///toolkit/components/search/SearchService.sys.mjs').SearchService;""")
        engines = run(a,"return (await ss.getVisibleEngines()).map(e=>[e.name,e.loadPath])")
        assert run(a,"return await m.syncOptions.search()"), engines
        a("""setTheme({accent:'#AABBCC',surface:'#112233',radius:17,bindings:{custom:'test'}});
            p.setBoolPref('cardbrowser.gridSnap',false)""")
        run(a,"await ss.setDefault((await ss.getVisibleEngines()).find(e=>e.name==='Bing'),ss.CHANGE_REASON.UNKNOWN);return true")
        sync(a,connect.replace(",false,",",true,"))
        sync(b,connect)
        assert read(b)==[False,'#AABBCC','#112233','Bing'], read(b)
        b("setTheme({accent:'#556677'});p.setBoolPref('cardbrowser.gridSnap',true)")
        sync(b)
        sync(a)
        assert read(a)==[True,'#556677','#112233','Bing'], read(a)
        b("p.setBoolPref('kivo.localSync.appearance',false);setTheme({accent:'#DDCCBB'})")
        a("setTheme({accent:'#CCAA00'});p.setBoolPref('cardbrowser.gridSnap',false)")
        sync(a)
        sync(b)
        sync(a)
        assert read(b)[:2]==[False,'#DDCCBB'], read(b)
        assert read(a)[1]=='#CCAA00', read(a)
        result=run(a,"""const device='00000000-0000-4000-8000-000000000001';
            const entry=v=>({v,n:9,id:'00000000-0000-4000-8000-000000000002'});
            const peer={preferences:{themeAccent:entry('#F010AB'),themeCanvas:entry('no'),
              searchEngine:entry('DuckDuckGo'),showConnections:entry(false)}};
            const state={settings:{'cardbrowser.settings.v1':JSON.stringify(theme())}};
            const engine=await m.syncOptions.search();
            const shared=m.syncOptions.preferences(state,null,[peer],device,engine);
            await m.syncOptions.apply(state.settings,shared,engine);
            return [theme().radius,theme().bindings.custom,p.getBoolPref('cardbrowser.showConnections',true)]""")
        assert result==[17,'test',False],result
        assert read(a)[1:]==['#F010AB','#112233','DuckDuckGo'], read(a)
        a("p.setBoolPref('kivo.localSync.settings',false)")
        assert a("return m.syncOptions.preferences({},null,[],'local','Bing')") is None
        assert run(a,"return await m.syncOptions.search()") is None
        print("Settings, appearance opt-out, search and mobile-compatible updates passed")
