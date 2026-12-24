"""Real browser chrome, isolated profiles and a simulated redemption response."""
import tempfile,base64,os
from pathlib import Path
from storage_test import browser, demo, wait

demo.use_staged_runtime()
demo.TEST_BETA_GATE=True
# Only the development Firefox runtime needs the forced tour. Packaged
# builds must decide to show onboarding from their actual first-run state.
if demo.EXE.name == "firefox.exe":
    demo.PREFS += 'user_pref("cardbrowser.firstFlight.preview",true);\n'
with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as directory:
    profile=Path(directory)/"fresh"
    gate="document.querySelector('#kivo-beta[open]')"
    with browser(profile,urls=[]) as a:
        wait(a,gate)
        identifier=a("return Services.prefs.getStringPref('cardbrowser.beta.profile')")
        assert a("return !document.querySelector('#kivo-tour')")
        if os.getenv("KIVO_GATE_SCREENSHOT"):
            Path(os.environ["KIVO_GATE_SCREENSHOT"]).write_bytes(base64.b64decode(a.call("WebDriver:TakeScreenshot",full=False)["value"]))
        a.call("WebDriver:PerformActions",actions=[dict(type="key",id="kbd",actions=[
            dict(type=kind,value=char) for char in "abcd" for kind in ("keyDown","keyUp")])])
        assert a("return document.querySelector('#kivo-beta input').value==='abcd'")
        a("""window.codeField=document.querySelector('#kivo-beta input');
          codeField.select();
          Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper).copyString('ABCD-EFGH-JKLM-NPQR-STUV');
          codeField.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,screenX:240,screenY:220,button:2}))""")
        wait(a,"document.getElementById('textbox-contextmenu')?.state==='open'")
        a("""document.getElementById('edit-contextmenu-paste').doCommand();
          document.getElementById('textbox-contextmenu').hidePopup()""")
        wait(a,"codeField.value==='ABCD-EFGH-JKLM-NPQR-STUV'")
        assert a("return !document.getElementById('cmd_newNavigatorTab').dispatchEvent(new Event('command',{cancelable:true,bubbles:true}))")
        print("PASS native Paste menu with unrelated commands still blocked")
        a("document.querySelector('#kivo-beta').dispatchEvent(new Event('cancel',{cancelable:true}))")
        assert a("return !!"+gate)
    with browser(profile,urls=[]) as a:
        wait(a,gate)
        assert a("return Services.prefs.getStringPref('cardbrowser.beta.profile')")==identifier
        a("""window.attempts=[];
        window.fetch=async (url,opts)=>{
            const data=JSON.parse(opts.body);
            if(url!=='https://kivo-browser.app/api/redeem'||opts.credentials!=='omit'||
               opts.method!=='POST'||opts.redirect!=='error'||opts.cache!=='no-store'||
               opts.referrerPolicy!=='no-referrer'||Object.keys(data).sort().join()!=='code,profile')throw Error();
            window.attempts.push(data.profile);
            if(data.code.startsWith('A'))return {status:403};
            if(data.code.startsWith('C'))return {status:429};
            if(window.attempts.length===3)throw Error('Interrupted response');
            return {ok:true,json:async()=>({ok:true})}
        };
        window.sendTestCode=c=>{
          document.querySelector('#kivo-beta input').value=c.repeat(20);
          document.querySelector('#kivo-beta form').requestSubmit()
        }; window.sendTestCode('A')""")
        wait(a,"document.querySelector('#kivo-beta [role=status]').textContent.includes('invalid')")
        a("window.sendTestCode('C')")
        wait(a,"document.querySelector('#kivo-beta [role=status]').textContent.includes('minute')")
        a("window.sendTestCode('B')")
        wait(a,"document.querySelector('#kivo-beta [role=status]').textContent.includes('connection')")
        a("window.sendTestCode('B')")
        wait(a,"!document.querySelector('#kivo-beta') && document.querySelector('#kivo-tour[open]')")
        assert a("return window.attempts")==[identifier]*4
        assert a("return !Services.prefs.prefHasUserValue('cardbrowser.beta.profile') && !Services.prefs.prefHasUserValue('cardbrowser.beta.pending')")
        a("Services.prefs.setStringPref('cardbrowser.beta.profile','legacy-retry-id')")
    with browser(profile,urls=[]) as a:
        assert a("return Services.prefs.getBoolPref('cardbrowser.beta.activated') && !document.querySelector('#kivo-beta')")
        assert a("return !Services.prefs.prefHasUserValue('cardbrowser.beta.profile')")
    demo.PREFS+='user_pref("cardbrowser.firstFlight.v1",true);\n'
    with browser(Path(directory)/"existing",urls=[]) as a:
        assert a("return !document.querySelector('#kivo-beta')")
    print("PASS fresh profile, restart, rejection, throttling, interrupted retry, activation before tour, identifier cleanup, offline return and existing profile")
