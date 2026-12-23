"""Opt-in public player smoke check. No sign-in or personal profile needed."""
import json
from pathlib import Path
import tempfile
import time

from storage_test import browser, demo, wait

demo.use_staged_runtime()
demo.SITES = ["https://open.spotify.com/", "about:blank"]
demo.PREFS += 'user_pref("cardbrowser.firstFlight.v1",true);\n'

with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp, browser(Path(tmp)/"profile") as js:
    logs = Path(tmp)/"profile/CardDiagnostics"
    js("""m.closeOverview();
        window.music=()=>Services.wm.getMostRecentWindow("CardBrowser:Diagnostics");
        window.btn=id=>music()?.document.getElementById("music-"+id);""")
    wait(js,"[...gBrowser.tabs].some(t=>t.linkedBrowser.contentPrincipal?.originNoSuffix==='https://open.spotify.com')")
    js("""window.tab=[...gBrowser.tabs].find(t=>t.linkedBrowser.contentPrincipal?.originNoSuffix==='https://open.spotify.com');
        gBrowser.selectedTab=[...gBrowser.tabs].find(t=>t!==tab);
        m.openPalette();
        const input=document.getElementById("palette-query");
        input.value=">spotify diagnostics";input.dispatchEvent(new Event("input",{bubbles:true}));""")
    wait(js,"document.querySelector('.palette-result')?.textContent.includes('Spotify diagnostics')")
    js("""document.querySelector('.palette-result').click()""")
    wait(js,"btn('record')?.onclick")
    assert js("btn('record').click();return !m.spotifyCapture")
    js("gBrowser.selectedTab=tab")
    wait(js,"gBrowser.selectedTab===tab && !tab.hasAttribute('pending')")
    js("btn('record').click()")
    wait(js,"m.spotifyCapture && btn('events').textContent.includes('page')")
    assert js("""const b=gBrowser.selectedBrowser,w=b.browsingContext.currentWindowGlobal;
        const before=btn("events").textContent;
        const media={type:"error",code:1,ready:2};
        m.spotifyCapture.media({},w,media);
        m.spotifyCapture.media(b,w,{...media,type:"PRIVATE_TOKEN"});
        m.spotifyCapture.media(b,w,{...media,code:"PRIVATE_TOKEN"});
        return before===btn("events").textContent && !before.includes("NaN")""")
    time.sleep(.35)
    js.call("Marionette:SetContext",value="content")
    try:
        js.call("WebDriver:ExecuteScript",args=[],newSandbox=True,script="""
            const audio=document.createElement("audio");
            document.body.append(audio);audio.muted=true;
            audio.src="data:audio/mp3;base64,QQ==";""")
    finally:
        js.call("Marionette:SetContext",value="chrome")
    wait(js,"Number(btn('errors').textContent)>0")
    js("gBrowser.selectedBrowser.reload()")
    wait(js,"btn('events').textContent.split('  page').length>=3")
    time.sleep(3)
    js("btn('record').click()")
    wait(js,"!btn('folder').disabled && !m.spotifyCapture")
    files=list(logs.glob("spotify-*.json"))
    assert len(files)==1
    raw=files[0].read_text()
    assert all(s not in raw for s in ["https:", "spotify.com","data:","PRIVATE_TOKEN","?","@"])
    report=json.loads(raw)
    assert set(report)=={"version","platform","build","events","durationMs"}
    assert any(e.get("type")=="error" and e["code"]==4 for e in report["events"])
    keys={"ms","kind","type","ready","code","protected","http","outcome","playing"}
    assert all(set(e)<=keys and isinstance(e["ms"],int) for e in report["events"])
    print("PASS palette, selected tab, error, reload and local report",sorted({e['kind'] for e in report["events"]}))
    js("btn('record').click();btn('discard').click()")
    assert js("return !m.spotifyCapture")
    js("btn('record').click();music().close()")
    wait(js,"!m.spotifyCapture")
    assert len(list(logs.glob("spotify-*.json")))==1
    print("PASS stopping, discard and close")
